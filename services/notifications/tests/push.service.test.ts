import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrpcAppError, GrpcStatusCode, type ActorContext } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { DevicePlatformProto, DeviceTokensService, maskDeviceToken } from '../src/push/device-tokens.service';
import { FcmPushDispatcher, type FcmTransportPort } from '../src/push/fcm-push.dispatcher';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const TOKEN_ID = '00000000-0000-4000-8000-000000000100';
const REQUEST_ID = '00000000-0000-4000-8000-000000000999';
const RAW_TOKEN = 'fcm-device-token-1234567890abcdef';

const actor: ActorContext = { userId: USER_ID, roles: ['USER'], requestId: REQUEST_ID };

function appErrorCode(error: unknown, code: number): boolean {
  return error instanceof GrpcAppError && error.code === code;
}

test('maskDeviceToken never leaks the full raw token', () => {
  assert.equal(maskDeviceToken(RAW_TOKEN), 'fcm-...cdef');
  assert.equal(maskDeviceToken('short'), '****');
});

test('DeviceTokensService validates, registers, masks listings, and enforces ownership on revoke', async () => {
  const now = new Date('2026-12-23T04:00:00.000Z');
  let revoked = false;
  const db = {
    deviceToken: {
      upsert: async ({ create }: { create: { platform: string } }) => ({ id: TOKEN_ID, platform: create.platform }),
      findMany: async () => [{ id: TOKEN_ID, userId: USER_ID, token: RAW_TOKEN, platform: 'ANDROID', revokedAt: null, createdAt: now, updatedAt: now }],
      findUnique: async ({ where }: { where: { id?: string; token?: string } }) =>
        where.id === TOKEN_ID
          ? { id: TOKEN_ID, userId: USER_ID, revokedAt: null }
          : { id: 'other', userId: OTHER_USER_ID, revokedAt: null },
      update: async () => {
        revoked = true;
        return {};
      },
    },
  } as unknown as PrismaClient;

  const service = new DeviceTokensService(db);

  await assert.rejects(
    service.registerDeviceToken({ token: 'tiny', platform: DevicePlatformProto.ANDROID }, actor),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );
  await assert.rejects(
    service.registerDeviceToken({ token: RAW_TOKEN, platform: DevicePlatformProto.UNSPECIFIED }, actor),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );

  const registered = await service.registerDeviceToken({ token: RAW_TOKEN, platform: DevicePlatformProto.ANDROID }, actor);
  assert.deepEqual(registered, { deviceTokenId: TOKEN_ID, platform: DevicePlatformProto.ANDROID });

  const list = await service.listDeviceTokens(actor);
  assert.equal(list.tokens.length, 1);
  assert.equal(list.tokens[0].tokenPreview, 'fcm-...cdef');
  assert.equal(JSON.stringify(list).includes(RAW_TOKEN), false);

  await assert.rejects(
    service.revokeDeviceToken({ deviceTokenId: '00000000-0000-4000-8000-000000000199' }, actor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );

  assert.deepEqual(await service.revokeDeviceToken({ deviceTokenId: TOKEN_ID }, actor), { revoked: true });
  assert.equal(revoked, true);
});

test('FcmPushDispatcher delivers to active tokens and auto-revokes UNREGISTERED tokens', async () => {
  const autoRevoked: string[] = [];
  const fakeTokens = {
    async listActiveTokensForUser() {
      return [
        { id: 't1', token: 'valid-token-1234567890', platform: 'ANDROID' },
        { id: 't2', token: 'stale-token-0987654321', platform: 'IOS' },
      ];
    },
    async revokeInvalidToken(token: string) {
      autoRevoked.push(token);
    },
  } as unknown as DeviceTokensService;

  const fakeTransport: FcmTransportPort = {
    async send({ token }) {
      if (token.startsWith('stale')) {
        return { ok: false, errorCode: 'UNREGISTERED' };
      }
      return { ok: true, messageId: 'fcm-msg-1' };
    },
  };

  const result = await new FcmPushDispatcher(fakeTokens, fakeTransport).dispatchPush({
    notificationId: 'n1',
    userId: USER_ID,
    templateKey: 'call.incoming',
    title: 'Incoming call',
    body: 'Tap to join',
    category: 'calls',
    deduplicationKey: 'call:1',
  });

  assert.deepEqual(result, {
    dispatched: true,
    deliveredCount: 1,
    failedCount: 1,
    providerMessageIds: ['fcm-msg-1'],
  });
  assert.deepEqual(autoRevoked, ['stale-token-0987654321']);
});
