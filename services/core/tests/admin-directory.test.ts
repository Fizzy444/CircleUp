import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Reflector } from '@nestjs/core';
import { GrpcAppError, GrpcStatusCode, type ActorContext } from '@circleup/common';
import { Prisma, PrismaClient } from '../generated/prisma';
import { REQUIRED_ROLES_METADATA } from '../src/auth/grpc-auth.guard';
import { AdminDirectoryController } from '../src/admin/directory.controller';
import { AdminDirectoryService } from '../src/admin/directory.service';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const REQ_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function actor(userId = ADMIN_ID, roles: ActorContext['roles'] = ['ADMIN']): ActorContext {
  return { userId, roles, requestId: REQ_ID };
}

function createFakeDb() {
  let seq = 1;
  const nextId = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
  const regions = new Map<string, { id: string; code: string; name: string; active: boolean; createdAt: Date; updatedAt: Date }>();
  const orgs = new Map<string, { id: string; regionId: string; code: string; name: string; active: boolean; createdAt: Date; updatedAt: Date }>();
  const users = new Map<string, { id: string; email: string; role: string; status: string; regionId: string | null; organizationId: string | null; createdAt: Date; profile: { displayName: string } }>([
    [ADMIN_ID, { id: ADMIN_ID, email: 'admin@circleup.local', role: 'ADMIN', status: 'ACTIVE', regionId: null, organizationId: null, createdAt: new Date(), profile: { displayName: 'Admin' } }],
    [USER_ID, { id: USER_ID, email: 'user@circleup.local', role: 'USER', status: 'ACTIVE', regionId: null, organizationId: null, createdAt: new Date(), profile: { displayName: 'Member' } }],
  ]);
  const audits: Array<{ action: string; resourceType: string; resourceId: string }> = [];
  let revokedCount = 0;

  const tx = {
    region: {
      findMany: async ({ where }: { where?: { active?: boolean } }) =>
        [...regions.values()].filter(r => where?.active === undefined || r.active === where.active),
      findUnique: async ({ where }: { where: { id: string } }) => regions.get(where.id) ?? null,
      create: async ({ data }: { data: { code: string; name: string; active: boolean } }) => {
        if ([...regions.values()].some(r => r.code === data.code)) {
          throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '6.19.0' });
        }
        const now = new Date();
        const row = { id: nextId(), ...data, createdAt: now, updatedAt: now };
        regions.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: { name?: string; active?: boolean } }) => {
        const existing = regions.get(where.id)!;
        const next = { ...existing, ...data, updatedAt: new Date() };
        regions.set(where.id, next);
        return next;
      },
    },
    organization: {
      findMany: async ({ where }: { where?: { regionId?: string; active?: boolean } }) =>
        [...orgs.values()].filter(
          o =>
            (where?.regionId === undefined || o.regionId === where.regionId) &&
            (where?.active === undefined || o.active === where.active),
        ),
      findUnique: async ({ where }: { where: { id: string } }) => orgs.get(where.id) ?? null,
      create: async ({ data }: { data: { regionId: string; code: string; name: string; active: boolean } }) => {
        if ([...orgs.values()].some(o => o.regionId === data.regionId && o.code === data.code)) {
          throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '6.19.0' });
        }
        const now = new Date();
        const row = { id: nextId(), ...data, createdAt: now, updatedAt: now };
        orgs.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: { name?: string; active?: boolean } }) => {
        const existing = orgs.get(where.id)!;
        const next = { ...existing, ...data, updatedAt: new Date() };
        orgs.set(where.id, next);
        return next;
      },
    },
    user: {
      findMany: async ({ where }: { where?: { role?: string; status?: string } }) =>
        [...users.values()].filter(
          u =>
            (where?.role === undefined || u.role === where.role) &&
            (where?.status === undefined || u.status === where.status),
        ),
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: { role?: string; status?: string } }) => {
        const existing = users.get(where.id)!;
        const next = { ...existing, ...data };
        users.set(where.id, next);
        return next;
      },
    },
    userSession: {
      updateMany: async () => {
        revokedCount++;
        return { count: 1 };
      },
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

  return { db, audits, getRevokedCount: () => revokedCount };
}

test('AdminDirectoryService manages regions and organizations with validation and audit logs', async () => {
  const { db, audits } = createFakeDb();
  const service = new AdminDirectoryService(db);

  const { region } = await service.createRegion(actor(), { code: 'us-west', name: 'US West' });
  assert.equal(region.code, 'US-WEST');
  assert.equal(region.active, true);

  await assert.rejects(
    () => service.createRegion(actor(), { code: 'US-WEST', name: 'Duplicate' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.ALREADY_EXISTS,
  );

  const { organization } = await service.createOrganization(actor(), {
    regionId: region.id,
    code: 'oak-high',
    name: 'Oak High School',
  });
  assert.equal(organization.code, 'OAK-HIGH');
  assert.equal((await service.listOrganizations(actor(), { regionId: region.id })).organizations.length, 1);

  await service.updateRegion(actor(), { regionId: region.id, active: false });
  assert.equal((await service.listRegions({})).regions.length, 0);
  assert.equal((await service.listRegions({ includeInactive: true })).regions.length, 1);

  await assert.rejects(
    () => service.createOrganization(actor(), { regionId: region.id, code: 'new-org', name: 'New Org' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.FAILED_PRECONDITION,
  );

  assert.equal(audits.length, 3);
  assert.equal(audits[0].action, 'region.created');
  assert.equal(audits[1].action, 'organization.created');
  assert.equal(audits[2].action, 'region.updated');
});

test('AdminDirectoryService manages user roles/statuses, prevents self-lockout, and revokes sessions on suspend', async () => {
  const { db, audits, getRevokedCount } = createFakeDb();
  const service = new AdminDirectoryService(db);

  assert.equal((await service.listAdminUsers(actor(), { role: 'USER' })).users.length, 1);

  await assert.rejects(
    () => service.updateUserRole(actor(), { userId: ADMIN_ID, role: 'USER', reason: 'self demote' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.FAILED_PRECONDITION,
  );
  await assert.rejects(
    () => service.updateUserStatus(actor(), { userId: ADMIN_ID, status: 'SUSPENDED', reason: 'self suspend' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.FAILED_PRECONDITION,
  );

  const promoted = await service.updateUserRole(actor(), {
    userId: USER_ID,
    role: 'MODERATOR',
    reason: 'Appointed community moderator',
  });
  assert.equal(promoted.user.role, 'MODERATOR');

  const suspended = await service.updateUserStatus(actor(), {
    userId: USER_ID,
    status: 'SUSPENDED',
    reason: 'Safety investigation',
  });
  assert.equal(suspended.user.status, 'SUSPENDED');
  assert.equal(getRevokedCount(), 1);
  assert.deepEqual(
    audits.map(entry => entry.action),
    ['user.role.updated', 'user.status.updated'],
  );

  const reflector = new Reflector();
  assert.deepEqual(reflector.get<string[]>(REQUIRED_ROLES_METADATA, AdminDirectoryController), ['ADMIN', 'MODERATOR']);
  assert.deepEqual(
    reflector.get<string[]>(REQUIRED_ROLES_METADATA, AdminDirectoryController.prototype.createRegion),
    ['ADMIN'],
  );
  assert.deepEqual(
    reflector.get<string[]>(REQUIRED_ROLES_METADATA, AdminDirectoryController.prototype.updateUserRole),
    ['ADMIN'],
  );
});
