import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrpcAppError, GrpcStatusCode, type ActorContext } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { PreferencesService, type PreferenceRow } from '../src/preferences/preferences.service';
import { DefaultGuardianAuthorizer, type GuardianAuthorizationPort } from '../src/preferences/preferences.types';

const TEEN_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const GUARDIAN_ID = '33333333-3333-4333-8333-333333333333';
const REQUEST_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeActor(userId: string, roles: ActorContext['roles']): ActorContext {
  return { userId, roles, requestId: REQUEST_ID };
}

function createFakeDb() {
  const rows = new Map<string, PreferenceRow>();
  let seq = 1;
  const keyOf = (userId: string, channel: string, category: string) => `${userId}:${channel}:${category}`;

  const db = {
    notificationPreference: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        [...rows.values()].filter(row => row.userId === where.userId),
      findUnique: async ({
        where,
      }: {
        where: { userId_channel_category: { userId: string; channel: string; category: string } };
      }) => {
        const key = where.userId_channel_category;
        return rows.get(keyOf(key.userId, key.channel, key.category)) ?? null;
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId_channel_category: { userId: string; channel: string; category: string } };
        create: Omit<PreferenceRow, 'id' | 'updatedAt'>;
        update: Partial<PreferenceRow>;
      }) => {
        const k = keyOf(
          where.userId_channel_category.userId,
          where.userId_channel_category.channel,
          where.userId_channel_category.category,
        );
        const existing = rows.get(k);
        if (existing) {
          const next: PreferenceRow = {
            ...existing,
            ...update,
            updatedAt: new Date(),
          };
          rows.set(k, next);
          return next;
        }
        const created: PreferenceRow = {
          id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
          ...create,
          updatedAt: new Date(),
        };
        rows.set(k, created);
        return created;
      },
    },
    $disconnect: async () => undefined,
  } as unknown as PrismaClient;

  return { db, rows };
}

test('PreferencesService allows self updates and enforces self/privileged read access', async () => {
  const { db } = createFakeDb();
  const service = new PreferencesService(db, new DefaultGuardianAuthorizer());
  const teen = makeActor(TEEN_ID, ['USER']);
  const admin = makeActor(ADMIN_ID, ['ADMIN']);
  const other = makeActor(GUARDIAN_ID, ['USER']);

  const updated = (
    await service.updatePreference(teen, {
      channel: 'CHANNEL_PUSH',
      category: 'Events',
      enabled: false,
    })
  ).preference;
  assert.equal(updated.userId, TEEN_ID);
  assert.equal(updated.channel, 1);
  assert.equal(updated.category, 'events');
  assert.equal(updated.enabled, false);
  assert.equal(updated.guardianLocked, false);

  const selfList = await service.getPreferences(teen, {});
  assert.equal(selfList.preferences.length, 1);

  const adminList = await service.getPreferences(admin, { userId: TEEN_ID });
  assert.equal(adminList.preferences.length, 1);

  await assert.rejects(
    () => service.getPreferences(other, { userId: TEEN_ID }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.PERMISSION_DENIED,
  );
});

test('PreferencesService enforces guardian lock, unlock, and authorization checks', async () => {
  const { db } = createFakeDb();
  const service = new PreferencesService(db, new DefaultGuardianAuthorizer());
  const teen = makeActor(TEEN_ID, ['USER']);
  const admin = makeActor(ADMIN_ID, ['ADMIN']);

  // Non-privileged caller cannot lock preferences.
  await assert.rejects(
    () =>
      service.setGuardianLock(teen, {
        userId: TEEN_ID,
        channel: 'SMS',
        category: 'safety',
        locked: true,
        enabled: true,
      }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.PERMISSION_DENIED,
  );

  // Admin locks safety SMS enabled.
  const locked = (
    await service.setGuardianLock(admin, {
      userId: TEEN_ID,
      channel: 'SMS',
      category: 'safety',
      locked: true,
      enabled: true,
    })
  ).preference;
  assert.equal(locked.guardianLocked, true);
  assert.equal(locked.lockedById, ADMIN_ID);
  assert.ok(locked.lockedAt);
  assert.equal(locked.enabled, true);

  // Teen cannot flip a guardian-locked preference.
  await assert.rejects(
    () => service.updatePreference(teen, { channel: 'SMS', category: 'safety', enabled: false }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.FAILED_PRECONDITION,
  );

  // Idempotent re-save with same value is allowed and preserves lock.
  const unchanged = (await service.updatePreference(teen, { channel: 'SMS', category: 'safety', enabled: true })).preference;
  assert.equal(unchanged.guardianLocked, true);
  assert.equal(unchanged.enabled, true);

  // CheckPreference reflects locked enabled state.
  assert.deepEqual(
    await service.checkPreference({ userId: TEEN_ID, channel: 'SMS', category: 'safety' }),
    { allowed: true, enabled: true, guardianLocked: true },
  );
  // Default when no row exists.
  assert.deepEqual(
    await service.checkPreference({ userId: TEEN_ID, channel: 'EMAIL', category: 'events' }),
    { allowed: true, enabled: true, guardianLocked: false },
  );

  // Unlock clears lockedById and lockedAt and restores user control.
  const unlocked = (
    await service.setGuardianLock(admin, {
      userId: TEEN_ID,
      channel: 'SMS',
      category: 'safety',
      locked: false,
    })
  ).preference;
  assert.equal(unlocked.guardianLocked, false);
  assert.equal(unlocked.lockedById, undefined);
  assert.equal(unlocked.lockedAt, undefined);

  const toggled = (await service.updatePreference(teen, { channel: 'SMS', category: 'safety', enabled: false })).preference;
  assert.equal(toggled.enabled, false);
  assert.deepEqual(
    await service.checkPreference({ userId: TEEN_ID, channel: 'SMS', category: 'safety' }),
    { allowed: false, enabled: false, guardianLocked: false },
  );
});

test('PreferencesService supports pluggable GuardianAuthorizationPort and rejects invalid input', async () => {
  const { db } = createFakeDb();
  const guardianPort: GuardianAuthorizationPort = {
    canManageGuardianLock: (actor, targetUserId) => actor.userId === GUARDIAN_ID && targetUserId === TEEN_ID,
  };
  const service = new PreferencesService(db, guardianPort);
  const guardian = makeActor(GUARDIAN_ID, ['USER']);

  const locked = (
    await service.setGuardianLock(guardian, {
      userId: TEEN_ID,
      channel: 'PUSH',
      category: 'location',
      locked: true,
      enabled: true,
    })
  ).preference;
  assert.equal(locked.guardianLocked, true);
  assert.equal(locked.lockedById, GUARDIAN_ID);

  await assert.rejects(
    () => service.updatePreference(guardian, { channel: 'CHANNEL_UNSPECIFIED', category: 'location', enabled: true }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    () => service.updatePreference(guardian, { channel: 'PUSH', category: 'unknown', enabled: true }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    () => service.getPreferences(guardian, { userId: 'not-a-uuid' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
});
