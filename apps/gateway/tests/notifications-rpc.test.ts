import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRouterTransport } from '@connectrpc/connect';
import { Metadata } from '@grpc/grpc-js';
import type { ClientGrpc } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';
import {
  ACTOR_ID_HEADER,
  ACTOR_ROLES_HEADER,
  IDEMPOTENCY_KEY_HEADER,
  REQUEST_ID_HEADER,
} from '@circleup/common';
import { Channel, NotificationsService } from '@circleup/generated/web/notifications/v1/notifications_pb';
import { createClient } from '@connectrpc/connect';
import { createNotificationsRoutes } from '../src/notifications/notifications-rpc';
import { ACTIVE_GATEWAY_PACKAGES, isActiveGatewayGrpcPath } from '../src/grpc-clients/service-registry';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const REQ_ID = '22222222-2222-4222-8222-222222222222';

test('notifications.v1 is active in gateway routing', () => {
  assert.ok(ACTIVE_GATEWAY_PACKAGES.includes('notifications.v1'));
  assert.equal(isActiveGatewayGrpcPath('/notifications.v1.NotificationsService/GetPreferences'), true);
});

test('createNotificationsRoutes forwards verified actor/request/idempotency metadata and masks errors', async () => {
  let capturedMetadata: Metadata | undefined;
  let capturedInput: unknown;

  const mockGrpcClient = {
    getService: () => ({
      enqueueNotification: () => throwError(() => new Error('internal secret db error')),
      listNotifications: () => of({ notificationIds: ['n-1'], page: { nextCursor: '' } }),
      markNotificationRead: () => of({}),
      markAllNotificationsRead: () => of({}),
      getUnreadCount: () => of({ unreadCount: 3 }),
      registerDeviceToken: () => of({}),
      revokeDeviceToken: () => of({}),
      listDeviceTokens: () => of({}),
      getPreferences: (input: unknown, metadata: Metadata) => {
        capturedInput = input;
        capturedMetadata = metadata;
        return of({
          preferences: [
            {
              id: 'pref-1',
              userId: USER_ID,
              channel: 2,
              category: 'events',
              enabled: true,
              guardianLocked: false,
              updatedAt: { seconds: '1700000000', nanos: 0 },
            },
          ],
        });
      },
      updatePreference: () =>
        of({
          preference: {
            id: 'pref-1',
            userId: USER_ID,
            channel: 2,
            category: 'events',
            enabled: false,
            guardianLocked: false,
            updatedAt: { seconds: '1700000001', nanos: 0 },
          },
        }),
      setGuardianLock: () =>
        of({
          preference: {
            id: 'pref-1',
            userId: USER_ID,
            channel: 3,
            category: 'safety',
            enabled: true,
            guardianLocked: true,
            lockedById: USER_ID,
            lockedAt: { seconds: '1700000002', nanos: 0 },
            updatedAt: { seconds: '1700000002', nanos: 0 },
          },
        }),
      checkPreference: () => of({ allowed: true, enabled: true, guardianLocked: false }),
    }),
  } as unknown as ClientGrpc;

  const transport = createRouterTransport(createNotificationsRoutes(mockGrpcClient));
  const client = createClient(NotificationsService, transport);

  const response = await client.getPreferences(
    { userId: USER_ID },
    {
      headers: {
        [REQUEST_ID_HEADER]: REQ_ID,
        [ACTOR_ID_HEADER]: USER_ID,
        [ACTOR_ROLES_HEADER]: 'USER',
        [IDEMPOTENCY_KEY_HEADER]: 'idem-123',
      },
    },
  );

  assert.deepEqual(capturedInput, { userId: USER_ID });
  assert.equal(capturedMetadata?.get(REQUEST_ID_HEADER)[0], REQ_ID);
  assert.equal(capturedMetadata?.get(ACTOR_ID_HEADER)[0], USER_ID);
  assert.equal(capturedMetadata?.get(ACTOR_ROLES_HEADER)[0], 'USER');
  assert.equal(capturedMetadata?.get(IDEMPOTENCY_KEY_HEADER)[0], 'idem-123');
  assert.equal(response.preferences.length, 1);
  assert.equal(response.preferences[0].channel, Channel.EMAIL);
  assert.equal((await client.getUnreadCount({}, { headers: { [ACTOR_ID_HEADER]: USER_ID, [ACTOR_ROLES_HEADER]: 'USER', [REQUEST_ID_HEADER]: REQ_ID } })).unreadCount, 3);

  await assert.rejects(
    () => client.enqueueNotification({ userId: USER_ID, templateKey: 'x', deduplicationKey: 'y', channel: Channel.EMAIL }),
    error => /Service temporarily unavailable/.test(String(error)) && !/secret/.test(String(error)),
  );
});
