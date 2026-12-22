import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Reflector } from '@nestjs/core';
import { GrpcAppError, GrpcStatusCode, type ActorContext } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { REQUIRED_ROLES_METADATA } from '../src/auth/grpc-auth.guard';
import { AuditController } from '../src/audit/audit.controller';
import { AuditService } from '../src/audit/audit.service';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const GROUP_ID = '22222222-2222-4222-8222-222222222222';
const REQ_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const admin: ActorContext = { userId: ADMIN_ID, roles: ['ADMIN'], requestId: REQ_ID };

test('AuditService lists, filters, and validates audit logs and dashboard metrics', async () => {
  const now = new Date('2026-12-22T04:00:00.000Z');
  const logs = [
    {
      id: '00000000-0000-4000-8000-000000000001',
      actorId: ADMIN_ID,
      action: 'region.created',
      resourceType: 'region',
      resourceId: GROUP_ID,
      details: { code: 'US-WEST' },
      createdAt: now,
    },
    {
      id: '00000000-0000-4000-8000-000000000002',
      actorId: null,
      action: 'report.submitted',
      resourceType: 'report',
      resourceId: GROUP_ID,
      details: { reason: 'spam' },
      createdAt: new Date(now.getTime() - 60_000),
    },
  ];
  const groups = [
    {
      id: GROUP_ID,
      name: 'Family',
      ownerId: ADMIN_ID,
      createdAt: now,
      updatedAt: now,
      _count: { memberships: 4, invitations: 1 },
    },
  ];

  const db = {
    auditLog: {
      findMany: async ({ where }: { where?: { action?: string; actorId?: string; resourceType?: string } }) =>
        logs.filter(
          log =>
            (!where?.action || log.action === where.action) &&
            (!where?.actorId || log.actorId === where.actorId) &&
            (!where?.resourceType || log.resourceType === where.resourceType),
        ),
    },
    user: {
      count: async ({ where }: { where?: { status?: string } } = {}) =>
        where?.status === 'ACTIVE' ? 8 : where?.status === 'PENDING' ? 2 : where?.status === 'SUSPENDED' ? 1 : 11,
    },
    group: {
      count: async () => 3,
      findMany: async () => groups,
      findUnique: async ({ where }: { where: { id: string } }) => groups.find(g => g.id === where.id) ?? null,
    },
    report: {
      count: async ({ where }: { where?: { status?: string } }) => (where?.status === 'OPEN' ? 4 : 1),
    },
    userSession: {
      count: async () => 6,
    },
    $disconnect: async () => undefined,
  } as unknown as PrismaClient;

  const service = new AuditService(db);

  const ids = await service.listAuditLogIds({});
  assert.equal(ids.auditLogIds.length, 2);

  const filtered = await service.queryAuditLogs(admin, {
    actorId: ADMIN_ID,
    resourceType: 'Region',
  });
  assert.equal(filtered.entries.length, 1);
  assert.equal(filtered.entries[0].detailsJson, '{"code":"US-WEST"}');

  await assert.rejects(
    () =>
      service.queryAuditLogs(admin, {
        since: { seconds: 2000, nanos: 0 },
        until: { seconds: 1000, nanos: 0 },
      }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );

  const summary = await service.getDashboardSummary();
  assert.equal(summary.totalUsers, 11);
  assert.equal(summary.activeUsers, 8);
  assert.equal(summary.pendingUsers, 2);
  assert.equal(summary.suspendedUsers, 1);
  assert.equal(summary.totalGroups, 3);
  assert.equal(summary.openReports, 4);
  assert.equal(summary.reviewingReports, 1);
  assert.equal(summary.activeSessions, 6);
  assert.equal(summary.recentAuditLogs.length, 2);

  const groupList = await service.listGroups(admin, {});
  assert.equal(groupList.groups[0].memberCount, 4);
  assert.equal(groupList.groups[0].activeInvitationCount, 1);

  const overview = await service.getGroupOverview(admin, { groupId: GROUP_ID });
  assert.equal(overview.group.name, 'Family');

  await assert.rejects(
    () => service.getGroupOverview(admin, { groupId: '33333333-3333-4333-8333-333333333333' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.NOT_FOUND,
  );

  const reflector = new Reflector();
  assert.deepEqual(reflector.get<string[]>(REQUIRED_ROLES_METADATA, AuditController), ['ADMIN', 'MODERATOR']);
});
