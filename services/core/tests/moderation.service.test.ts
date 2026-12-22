import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Reflector } from '@nestjs/core';
import { GrpcAppError, GrpcStatusCode, type ActorContext } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { REQUIRED_ROLES_METADATA } from '../src/auth/grpc-auth.guard';
import { BlocksController, ModerationController } from '../src/moderation/moderation.controller';
import { ModerationService } from '../src/moderation/moderation.service';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const MOD_ID = '33333333-3333-4333-8333-333333333333';
const REQ_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeActor(userId: string, roles: ActorContext['roles'] = ['USER']): ActorContext {
  return { userId, roles, requestId: REQ_ID };
}

function createFakeDb() {
  let seq = 1;
  const nextId = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
  const users = new Set([USER_A, USER_B, MOD_ID]);
  const reports = new Map<string, { id: string; reporterId: string; targetType: string; targetId: string; reason: string; status: string; createdAt: Date; updatedAt: Date }>();
  const actions: Array<{ id: string; reportId: string; moderatorId: string; action: string; reason: string; createdAt: Date }> = [];
  const blocks = new Map<string, { id: string; blockerId: string; blockedUserId: string; reason: string | null; createdAt: Date }>();
  const audits: Array<{ action: string; resourceType: string; resourceId: string }> = [];

  const blockKey = (a: string, b: string) => `${a}:${b}`;

  const tx = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => (users.has(where.id) ? { id: where.id } : null),
    },
    report: {
      create: async ({ data }: { data: { reporterId: string; targetType: string; targetId: string; reason: string; status: string } }) => {
        const now = new Date();
        const row = { id: nextId(), ...data, createdAt: now, updatedAt: now };
        reports.set(row.id, row);
        return row;
      },
      findUnique: async ({ where, include }: { where: { id: string }; include?: { actions?: unknown } }) => {
        const row = reports.get(where.id);
        if (!row) return null;
        if (include?.actions) {
          return { ...row, actions: actions.filter(a => a.reportId === row.id) };
        }
        return row;
      },
      findMany: async ({ where }: { where?: { status?: string } }) =>
        [...reports.values()].filter(r => !where?.status || r.status === where.status),
      update: async ({ where, data }: { where: { id: string }; data: { status: string } }) => {
        const row = reports.get(where.id)!;
        const next = { ...row, ...data, updatedAt: new Date() };
        reports.set(where.id, next);
        return next;
      },
    },
    moderationAction: {
      create: async ({ data }: { data: { reportId: string; moderatorId: string; action: string; reason: string } }) => {
        const row = { id: nextId(), ...data, createdAt: new Date() };
        actions.push(row);
        return row;
      },
    },
    userBlock: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { blockerId_blockedUserId: { blockerId: string; blockedUserId: string } };
        create: { blockerId: string; blockedUserId: string; reason: string | null };
        update: { reason: string | null };
      }) => {
        const k = blockKey(where.blockerId_blockedUserId.blockerId, where.blockerId_blockedUserId.blockedUserId);
        const existing = blocks.get(k);
        if (existing) {
          const next = { ...existing, ...update };
          blocks.set(k, next);
          return next;
        }
        const created = { id: nextId(), ...create, createdAt: new Date() };
        blocks.set(k, created);
        return created;
      },
      deleteMany: async ({ where }: { where: { blockerId: string; blockedUserId: string } }) => {
        const deleted = blocks.delete(blockKey(where.blockerId, where.blockedUserId));
        return { count: deleted ? 1 : 0 };
      },
      findMany: async ({ where }: { where: { blockerId: string } }) =>
        [...blocks.values()].filter(b => b.blockerId === where.blockerId),
      findFirst: async ({ where }: { where: { OR: Array<{ blockerId: string; blockedUserId: string }> } }) =>
        where.OR.map(pair => blocks.get(blockKey(pair.blockerId, pair.blockedUserId))).find(Boolean) ?? null,
    },
    auditLog: {
      create: async ({ data }: { data: { action: string; resourceType: string; resourceId: string } }) => {
        audits.push(data);
        return { id: nextId(), ...data };
      },
    },
  };

  const db = {
    ...tx,
    $transaction: async <T>(fn: (client: typeof tx) => Promise<T>) => fn(tx),
    $disconnect: async () => undefined,
  } as unknown as PrismaClient;

  return { db, audits };
}

test('ModerationService validates report submissions and enforces legal moderation transitions', async () => {
  const { db, audits } = createFakeDb();
  const service = new ModerationService(db);
  const reporter = makeActor(USER_A, ['USER']);
  const moderator = makeActor(MOD_ID, ['MODERATOR']);

  await assert.rejects(
    () => service.submitReport(reporter, { targetType: 'user', targetId: USER_A, reason: 'self report test' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );

  const { reportId } = await service.submitReport(reporter, {
    targetType: 'user',
    targetId: USER_B,
    reason: 'Harassment in group chat',
  });
  assert.ok(reportId);

  assert.equal((await service.listReports(moderator, { status: 'OPEN' })).reports.length, 1);

  await service.moderateReport(moderator, {
    reportId,
    status: 'REVIEWING',
    reason: 'Assigned to safety team',
  });
  await service.moderateReport(moderator, {
    reportId,
    status: 'RESOLVED',
    reason: 'Warning issued to user',
  });

  // Cannot re-open terminal report.
  await assert.rejects(
    () => service.moderateReport(moderator, { reportId, status: 'OPEN', reason: 'Reopen attempt' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.FAILED_PRECONDITION,
  );

  const detail = await service.getReport(moderator, { reportId });
  assert.equal(detail.report.status, 3);
  assert.equal(detail.actions.length, 2);
  assert.deepEqual(
    audits.map(entry => entry.action),
    ['report.submitted', 'report.moderated', 'report.moderated'],
  );

  const reflector = new Reflector();
  assert.deepEqual(reflector.get<string[]>(REQUIRED_ROLES_METADATA, ModerationController), ['ADMIN', 'MODERATOR']);
  assert.equal(reflector.get<string[] | undefined>(REQUIRED_ROLES_METADATA, BlocksController), undefined);
});

test('ModerationService manages idempotent bidirectional user blocks and rejects self-blocks', async () => {
  const { db } = createFakeDb();
  const service = new ModerationService(db);
  const userA = makeActor(USER_A, ['USER']);

  await assert.rejects(
    () => service.createBlock(userA, { blockedUserId: USER_A }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    () => service.createBlock(userA, { blockedUserId: '44444444-4444-4444-8444-444444444444' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.NOT_FOUND,
  );

  await service.createBlock(userA, { blockedUserId: USER_B, reason: 'Unwanted messages' });
  await service.createBlock(userA, { blockedUserId: USER_B, reason: 'Updated reason' });

  const list = await service.listBlocks(userA, {});
  assert.equal(list.blocks.length, 1);
  assert.equal(list.blocks[0].reason, 'Updated reason');

  assert.deepEqual(await service.checkBlocked(userA, { userAId: USER_A, userBId: USER_B }), { blocked: true });
  assert.deepEqual(await service.checkBlocked(userA, { userAId: USER_B, userBId: USER_A }), { blocked: true });

  assert.deepEqual(await service.removeBlock(userA, { blockedUserId: USER_B }), { removed: true });
  assert.deepEqual(await service.removeBlock(userA, { blockedUserId: USER_B }), { removed: false });
  assert.deepEqual(await service.checkBlocked(userA, { userAId: USER_A, userBId: USER_B }), { blocked: false });
});
