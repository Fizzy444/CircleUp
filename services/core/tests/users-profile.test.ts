import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrpcAppError, GrpcStatusCode, type ActorContext } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { ActiveAccountService } from '../src/auth/active-account.service';
import { UsersService } from '../src/users/users.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const REGION_ID = '44444444-4444-4444-8444-444444444444';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';
const actor: ActorContext = { userId: USER_ID, roles: ['USER'], requestId: REQUEST_ID };

const activeAccount = {
  assertActive: async () => ({ id: USER_ID, role: 'USER', status: 'ACTIVE' }),
} as unknown as ActiveAccountService;

test('getMe returns authenticated account details and profile', async () => {
  const createdAt = new Date('2026-12-20T10:15:30.250Z');
  const db = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === USER_ID
          ? {
              id: USER_ID,
              email: 'alice@example.com',
              status: 'ACTIVE',
              role: 'USER',
              dateOfBirth: new Date('1998-05-14T00:00:00.000Z'),
              regionId: REGION_ID,
              organizationId: null,
              createdAt,
              profile: { displayName: 'Alice', avatarKey: 'avatars/alice.jpg' },
            }
          : null,
    },
  } as unknown as PrismaClient;

  const result = await new UsersService(db, activeAccount).getMe(actor);
  assert.deepEqual(result, {
    userId: USER_ID,
    email: 'alice@example.com',
    displayName: 'Alice',
    avatarKey: 'avatars/alice.jpg',
    accountStatus: 'ACTIVE',
    accountRole: 'USER',
    dateOfBirth: '1998-05-14',
    regionId: REGION_ID,
    createdAt: { seconds: Math.floor(createdAt.getTime() / 1000), nanos: 250_000_000 },
  });
});

test('getMe rejects when active account check fails', async () => {
  const db = {} as PrismaClient;
  const revoked = {
    assertActive: async () => {
      throw GrpcAppError.unauthenticated('Your session has expired. Sign in again.', REQUEST_ID);
    },
  } as unknown as ActiveAccountService;

  await assert.rejects(
    new UsersService(db, revoked).getMe(actor),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.UNAUTHENTICATED,
  );
});

test('updateProfile trims fields, clears avatar, and rejects invalid/no-op updates', async () => {
  const updatedAt = new Date('2026-12-21T12:00:00.500Z');
  let lastUpdate: Record<string, unknown> | undefined;
  const db = {
    userProfile: {
      upsert: async ({ update }: { update: Record<string, unknown> }) => {
        lastUpdate = update;
        return {
          userId: USER_ID,
          displayName: (update.displayName as string) ?? 'Alice',
          avatarKey: update.avatarKey === null ? null : (update.avatarKey as string) ?? null,
          updatedAt,
        };
      },
    },
  } as unknown as PrismaClient;

  const service = new UsersService(db, activeAccount);

  const updated = await service.updateProfile(
    { displayName: '  Alice M.  ', avatarKey: 'avatars/user-1/pic.png' },
    actor,
  );
  assert.deepEqual(lastUpdate, { displayName: 'Alice M.', avatarKey: 'avatars/user-1/pic.png' });
  assert.equal(updated.displayName, 'Alice M.');
  assert.equal(updated.avatarKey, 'avatars/user-1/pic.png');

  const cleared = await service.updateProfile({ clearAvatar: true }, actor);
  assert.deepEqual(lastUpdate, { avatarKey: null });
  assert.equal(cleared.avatarKey, undefined);

  await assert.rejects(
    service.updateProfile({}, actor),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    service.updateProfile({ clearAvatar: true, avatarKey: 'avatars/a.png' }, actor),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    service.updateProfile({ displayName: '   ' }, actor),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    service.updateProfile({ displayName: 'x'.repeat(81) }, actor),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    service.updateProfile({ avatarKey: '../secrets/key.pem' }, actor),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    service.updateProfile({ avatarKey: '/leading-slash.png' }, actor),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
});
