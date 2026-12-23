import { fromBinary, toBinary, type DescMessage, type DescMethodUnary, type DescService } from '@bufbuild/protobuf';
import { Code, ConnectError, type ConnectRouter } from '@connectrpc/connect';
import { Metadata } from '@grpc/grpc-js';
import { loadSync, type ServiceDefinition } from '@grpc/proto-loader';
import type { ClientGrpc } from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { firstValueFrom, type Observable } from 'rxjs';
import {
  applyActorMetadata, IDEMPOTENCY_KEY_HEADER, parseActorContext, readIdempotencyKey,
  readRequestId, REQUEST_ID_HEADER, toSafeClientError,
} from '@circleup/common';
import { getGatewayServiceDefinition, PROTO_ROOT, type GatewayServiceKey } from './service-registry';

type UnaryClient = Record<string, (input: object, metadata: Metadata, options: { deadline: Date }) => Observable<object>>;

export function createDomainRoutes(client: ClientGrpc, key: GatewayServiceKey, services: readonly DescService[], allowed?: readonly string[]) {
  const definition = getGatewayServiceDefinition(key);
  const packages = loadSync(definition.protoFiles.map(file => resolve(PROTO_ROOT, file)), { includeDirs: [PROTO_ROOT] });

  return (router: ConnectRouter) => {
    for (const service of services) {
      const downstream = client.getService<UnaryClient>(service.name);
      const native = packages[service.typeName] as ServiceDefinition;
      for (const method of service.methods) {
        if (allowed && !allowed.includes(method.name)) continue;
        if (method.methodKind !== 'unary') throw new Error(`Unsupported streaming RPC: ${service.typeName}/${method.name}`);
        const codec = native?.[method.name];
        const call = downstream[method.localName] ?? downstream[method.name];
        if (!codec || typeof call !== 'function') throw new Error(`Missing native RPC: ${service.typeName}/${method.name}`);

        const unary = method as DescMethodUnary<DescMessage, DescMessage>;
        router.rpc(unary, async (request, ctx) => {
          const requestId = readRequestId(ctx.requestHeader) ?? randomUUID();
          const metadata = new Metadata();
          metadata.set(REQUEST_ID_HEADER, requestId);
          const actor = parseActorContext(ctx.requestHeader, requestId);
          if (actor) applyActorMetadata(metadata, actor);
          const idempotencyKey = readIdempotencyKey(ctx.requestHeader);
          if (idempotencyKey) metadata.set(IDEMPOTENCY_KEY_HEADER, idempotencyKey);
          ctx.responseHeader.set(REQUEST_ID_HEADER, requestId);
          ctx.responseHeader.set('cache-control', 'no-store');

          try {
            // Use the existing proto-loader codecs to preserve optional fields, enum values,
            // nested timestamps and int64 values across the two protobuf representations.
            const input = codec.requestDeserialize(Buffer.from(toBinary(method.input, request)));
            const limit = key === 'media' ? 45_000 : 10_000;
            const deadline = new Date(Date.now() + Math.min(ctx.timeoutMs() ?? limit, limit));
            const response = await firstValueFrom(call(input, metadata, { deadline }));
            return fromBinary(method.output, codec.responseSerialize(response));
          } catch (error) {
            const safe = toSafeClientError(error, requestId);
            throw new ConnectError(safe.message, safe.code as Code, { [REQUEST_ID_HEADER]: requestId, 'cache-control': 'no-store' });
          }
        });
      }
    }
  };
}
