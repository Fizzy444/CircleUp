import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Reflector } from '@nestjs/core';
import { GrpcAppError, GrpcStatusCode, type ActorContext } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { REQUIRED_ROLES_METADATA } from '../src/auth/grpc-auth.guard';
import { AdminOpsController } from '../src/admin-ops/admin-ops.controller';
import { AdminOpsService } from '../src/admin-ops/admin-ops.service';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const USER_A = '22222222-2222-4222-8222-222222222222';
const USER_B = '33333333-3333-4333-8333-333333333333';
const GROUP_ID = '44444444-4444-4444-8444-444444444444';
const REQ_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const admin: ActorContext = { userId: ADMIN_ID, roles: ['ADMIN'], requestId: REQ_ID };

test('AdminOpsService manages user session revocation and manual email verification with audit logs', async () => {
  const users = new Map<string, { id: string; email: string; role: string; status: string; dateOfBirth: Date; regionId: string | null; organizationId: string | null; createdAt: Date; profile: { displayName: string }; _count: { sessions: number; memberships: number } }>([
    [USER_A, { id: USER_A, email: 'a@example.com', role: 'USER', status: 'PENDING', dateOfBirth: new Date('2000-01-01'), regionId: null, organizationId: null, createdAt: new Date(), profile: { displayName: 'Alice' }, _count: { sessions: 2, memberships: 1 } }],
  ]);
  const audits: string[] = [];
  let tokensUsed = 0;

  const tx = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: { status: string } }) => {
        const next = { ...users.get(where.id)!, ...data };
        users.set(where.id, next);
        return next;
      },
    },
    userSession: { updateMany: async () => ({ count: 2 }) },
    verificationToken: {
      updateMany: async () => {
        tokensUsed++;
        return { count: 1 };
      },
    },
    auditLog: {
      create: async ({ data }: { data: { action: string } }) => {
        audits.push(data.action);
      },
    },
  };
  const db = { ...tx, $transaction: async <T>(fn: (c: typeof tx) => Promise<T>) => fn(tx), $disconnect: async () => undefined } as unknown as PrismaClient;
  const service = new AdminOpsService(db);

  const detail = await service.getUserDetails(admin, { userId: USER_A });
  assert.equal(detail.user.dateOfBirth, '2000-01-01');
  assert.equal(detail.user.activeSessionCount, 2);

  const revoked = await service.revokeUserSessions(admin, { userId: USER_A, reason: 'Account takeover report' });
  assert.equal(revoked.revokedCount, 2);

  const verified = await service.forceVerifyEmail(admin, { userId: USER_A, reason: 'Verified via support ticket' });
  assert.equal(verified.status, 'ACTIVE');
  assert.equal(tokensUsed, 1);

  await assert.rejects(
    () => service.forceVerifyEmail(admin, { userId: USER_A, reason: 'Already active' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.FAILED_PRECONDITION,
  );
  assert.deepEqual(audits, ['user.sessions.revoked', 'user.email.force_verified']);
});

test('AdminOpsService enforces owner-safe group removal and ownership transfer', async () => {
  const group = { id: GROUP_ID, ownerId: USER_A };
  const memberships = new Map<string, { groupId: string; userId: string; role: string; createdAt: Date; user: { profile: { displayName: string } } }>([
    [USER_A, { groupId: GROUP_ID, userId: USER_A, role: 'OWNER', createdAt: new Date(), user: { profile: { displayName: 'Alice' } } }],
    [USER_B, { groupId: GROUP_ID, userId: USER_B, role: 'MEMBER', createdAt: new Date(), user: { profile: { displayName: 'Bob' } } }],
  ]);
  const audits: string[] = [];

  const tx = {
    group: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === GROUP_ID ? { ...group, memberships: [...memberships.values()] } : null,
      update: async ({ data }: { data: { ownerId: string } }) => {
        group.ownerId = data.ownerId;
        return group;
      },
    },
    groupMembership: {
      findUnique: async ({ where }: { where: { groupId_userId: { userId: string } } }) =>
        memberships.get(where.groupId_userId.userId) ?? null,
      update: async ({ where, data }: { where: { groupId_userId: { userId: string } }; data: { role: string } }) => {
        const next = { ...memberships.get(where.groupId_userId.userId)!, ...data };
        memberships.set(where.groupId_userId.userId, next);
        return next;
      },
      updateMany: async ({ where, data }: { where: { userId: string }; data: { role: string } }) => {
        const existing = memberships.get(where.userId);
        if (!existing) return { count: 0 };
        memberships.set(where.userId, { ...existing, ...data });
        return { count: 1 };
      },
      deleteMany: async ({ where }: { where: { userId: string } }) => ({
        count: memberships.delete(where.userId) ? 1 : 0,
      }),
    },
    auditLog: { create: async ({ data }: { data: { action: string } }) => audits.push(data.action) },
  };
  const db = { ...tx, $transaction: async <T>(fn: (c: typeof tx) => Promise<T>) => fn(tx), $disconnect: async () => undefined } as unknown as PrismaClient;
  const service = new AdminOpsService(db);

  assert.equal((await service.getGroupMembers(admin, { groupId: GROUP_ID })).members.length, 2);

  await assert.rejects(
    () => service.removeGroupMember(admin, { groupId: GROUP_ID, userId: USER_A, reason: 'Cannot remove owner' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.FAILED_PRECONDITION,
  );

  const transfer = await service.transferGroupOwnership(admin, {
    groupId: GROUP_ID,
    newOwnerId: USER_B,
    reason: 'Owner requested transfer',
  });
  assert.deepEqual(transfer, { groupId: GROUP_ID, previousOwnerId: USER_A, newOwnerId: USER_B });
  assert.equal(memberships.get(USER_B)?.role, 'OWNER');
  assert.equal(memberships.get(USER_A)?.role, 'ADMIN');

  assert.deepEqual(
    await service.removeGroupMember(admin, { groupId: GROUP_ID, userId: USER_A, reason: 'Removed after transfer' }),
    { removed: true },
  );
  assert.deepEqual(audits, ['group.ownership.transferred', 'group.member.admin_removed']);

  const reflector = new Reflector();
  assert.deepEqual(reflector.get<string[]>(REQUIRED_ROLES_METADATA, AdminOpsController), ['ADMIN', 'MODERATOR']);
  assert.deepEqual(
    reflector.get<string[]>(REQUIRED_ROLES_METADATA, AdminOpsController.prototype.transferGroupOwnership),
    ['ADMIN'],
  );
});
