import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRouterTransport } from '@connectrpc/connect';
import { ClientProxyFactory, type ClientGrpc } from '@nestjs/microservices';
import { activityRoutes } from '../src/grpc-clients/activity-routes';
import {
  getGatewayServiceDefinition,
  buildGatewayClientOptions,
  isActiveGatewayGrpcPath,
} from '../src/grpc-clients/service-registry';

test('only the 29 client RPCs mount on the native activity definitions', () => {
  const clients = (['core', 'expenses', 'events', 'media'] as const).map(
    (key) =>
      ClientProxyFactory.create(
        buildGatewayClientOptions(
          getGatewayServiceDefinition(key),
          'localhost:50051',
        ),
      ),
  );
  try {
    createRouterTransport((router) => {
      const [core, expenses, events, media] =
        clients as unknown as ClientGrpc[];
      activityRoutes(router, core, expenses, events, media);
      assert.equal(router.handlers.length, 29);
      for (const handler of router.handlers)
        assert.ok(isActiveGatewayGrpcPath(handler.requestPath));
    });
  } finally {
    clients.forEach((client) => client.close());
  }
});
