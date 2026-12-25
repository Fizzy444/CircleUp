import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRouterTransport } from '@connectrpc/connect';
import { ClientProxyFactory, type ClientGrpc } from '@nestjs/microservices';
import { activityRoutes, memberRoutes } from '../src/grpc-clients/activity-routes';
import {
  getGatewayServiceDefinition,
  buildGatewayClientOptions,
  isActiveGatewayGrpcPath,
} from '../src/grpc-clients/service-registry';

test('all member and activity RPCs mount on the native definitions', () => {
  const clients = (['core', 'expenses', 'events', 'media', 'calls'] as const).map(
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
      const [core, expenses, events, media, calls] =
        clients as unknown as ClientGrpc[];
      activityRoutes(router, core, expenses, events, media);
      memberRoutes(router, core, calls);
      assert.equal(router.handlers.length, 65);
      for (const method of ['ListMessages', 'SendMessage', 'EditMessage', 'DeleteMessage', 'SendFriendRequest', 'RespondFriendRequest', 'CancelFriendRequest', 'ListSocialOverview', 'ListDirectMessages', 'SendDirectMessage']) {
        assert.ok(router.handlers.some(handler => handler.requestPath === '/groups.v1.GroupsService/' + method));
      }
      assert.ok(!router.handlers.some(handler => handler.requestPath.endsWith('/ProcessLiveKitWebhook')));
      for (const handler of router.handlers)
        assert.ok(isActiveGatewayGrpcPath(handler.requestPath));
    });
  } finally {
    clients.forEach((client) => client.close());
  }
});
