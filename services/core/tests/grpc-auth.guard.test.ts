import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Metadata, status } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import { lastValueFrom, throwError } from 'rxjs';
import {
  ACTOR_ID_HEADER,
  ACTOR_ROLES_HEADER,
  GrpcAppError,
  REQUEST_ID_HEADER,
} from '@circleup/common';
import {
  GrpcAuthGuard,
  PUBLIC_RPC_METADATA,
  REQUIRED_ROLES_METADATA,
  getActorContext,
} from '../src/auth/grpc-auth.guard';
import { GrpcErrorInterceptor } from '../src/common/grpc-error.interceptor';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';

function makeContext(metadata: Metadata, handlerMeta: Record<string, unknown> = {}): ExecutionContext {
  const handler = () => undefined;
  const cls = class TestController {};
  for (const [key, value] of Object.entries(handlerMeta)) {
    Reflect.defineMetadata(key, value, handler);
  }
  return {
    getHandler: () => handler,
    getClass: () => cls,
    switchToRpc: () => ({ getContext: () => metadata }),
  } as unknown as ExecutionContext;
}

function makeMetadata(values: Record<string, string>): Metadata {
  const metadata = new Metadata();
  for (const [k, v] of Object.entries(values)) {
    metadata.set(k, v);
  }
  return metadata;
}

function rpcCode(error: unknown, expected: number): boolean {
  return error instanceof RpcException && (error.getError() as { code: number }).code === expected;
}

test('GrpcAuthGuard permits @PublicRpc methods without actor metadata', () => {
  const guard = new GrpcAuthGuard(new Reflector());
  const ctx = makeContext(new Metadata(), { [PUBLIC_RPC_METADATA]: true });
  assert.equal(guard.canActivate(ctx), true);
});

test('GrpcAuthGuard rejects protected calls missing actor metadata', () => {
  const guard = new GrpcAuthGuard(new Reflector());
  const ctx = makeContext(makeMetadata({ [REQUEST_ID_HEADER]: REQUEST_ID }));
  assert.throws(() => guard.canActivate(ctx), error => rpcCode(error, status.UNAUTHENTICATED));
});

test('GrpcAuthGuard enforces @Roles metadata and stores verified ActorContext', () => {
  const guard = new GrpcAuthGuard(new Reflector());
  const userMeta = makeMetadata({
    [ACTOR_ID_HEADER]: USER_ID,
    [ACTOR_ROLES_HEADER]: 'USER',
    [REQUEST_ID_HEADER]: REQUEST_ID,
  });
  assert.throws(
    () => guard.canActivate(makeContext(userMeta, { [REQUIRED_ROLES_METADATA]: ['ADMIN'] })),
    error => rpcCode(error, status.PERMISSION_DENIED),
  );

  const adminMeta = makeMetadata({
    [ACTOR_ID_HEADER]: USER_ID,
    [ACTOR_ROLES_HEADER]: 'ADMIN',
    [REQUEST_ID_HEADER]: REQUEST_ID,
  });
  assert.equal(guard.canActivate(makeContext(adminMeta, { [REQUIRED_ROLES_METADATA]: ['ADMIN'] })), true);
  assert.deepEqual(getActorContext(adminMeta), { userId: USER_ID, roles: ['ADMIN'], requestId: REQUEST_ID });
});

test('GrpcErrorInterceptor converts GrpcAppError and masks unknown errors', async () => {
  const interceptor = new GrpcErrorInterceptor();
  const ctx = {} as ExecutionContext;

  await assert.rejects(
    lastValueFrom(interceptor.intercept(ctx, { handle: () => throwError(() => GrpcAppError.notFound('Missing')) })),
    error => rpcCode(error, status.NOT_FOUND),
  );

  await assert.rejects(
    lastValueFrom(interceptor.intercept(ctx, { handle: () => throwError(() => new Error('secret db error')) })),
    error =>
      rpcCode(error, status.INTERNAL) &&
      (error as RpcException).getError() instanceof Object &&
      ((error as RpcException).getError() as { message: string }).message === 'Service temporarily unavailable.',
  );
});
