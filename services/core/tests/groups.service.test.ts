import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrpcAppError, GrpcStatusCode, type ActorContext, type DomainEvent, type EventPublisher } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { GroupsService } from '../src/groups/groups.service';
import { GroupRoleProto, GroupStatusProto } from '../src/groups/groups.types';

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const MEMBER_ID = '00000000-0000-4000-8000-000000000002';
const GROUP_ID = '00000000-0000-4000-8000-000000000010';
const MEMBERSHIP_ID = '00000000-0000-4000-8000-000000000100';
const REQUEST_ID = '00000000-0000-4000-8000-000000000999';

const ownerActor: ActorContext = { userId: OWNER_ID, roles: ['USER'], requestId: REQUEST_ID };
const memberActor: ActorContext = { userId: MEMBER_ID, roles: ['USER'], requestId: REQUEST_ID };
const adminActor: ActorContext = { userId: MEMBER_ID, roles: ['ADMIN'], requestId: REQUEST_ID };

function createFakePublisher() {
  const published: DomainEvent[] = [];
  const publisher: EventPublisher = {
    async publish(event) {
      published.push(event);
      return { eventId: event.eventId, targets: [] };
    },
    async close() {},
  };
  return { publisher, published };
}

function appErrorCode(error: unknown, code: number): boolean {
  return error instanceof GrpcAppError && error.code === code;
}

test('createGroup creates ACTIVE group with OWNER membership, audit log, and group.member.joined event', async () => {
  const { publisher, published } = createFakePublisher();
  let createdAction = '';
  const tx = {
    group: {
      create: async () => ({ id: GROUP_ID, status: 'ACTIVE' }),
    },
    auditLog: {
      create: async ({ data }: { data: { action: string } }) => {
        createdAction = data.action;
        return { id: 'audit-1' };
      },
    },
  };
  const db = {
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const service = new GroupsService(db, publisher);
  await assert.rejects(
    service.createGroup({ name: '   ' }, ownerActor),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );

  const result = await service.createGroup({ name: ' Weekend Trip ' }, ownerActor);
  assert.deepEqual(result, { groupId: GROUP_ID, status: GroupStatusProto.ACTIVE });
  assert.equal(createdAction, 'GROUP_CREATED');
  assert.equal(published[0].name, 'group.member.joined');
  assert.deepEqual(published[0].payload, { groupId: GROUP_ID, userId: OWNER_ID });
});

test('getMembership allows self lookup, blocks non-members inspecting others, and hides DELETED groups', async () => {
  const { publisher } = createFakePublisher();
  const db = {
    group: {
      findUnique: async () => ({ id: GROUP_ID, status: 'ACTIVE' }),
    },
    groupMembership: {
      findUnique: async ({ where }: { where: { groupId_userId: { userId: string } } }) =>
        where.groupId_userId.userId === OWNER_ID ? { id: MEMBERSHIP_ID, role: 'OWNER' } : null,
    },
  } as unknown as PrismaClient;

  const service = new GroupsService(db, publisher);
  const self = await service.getMembership({ groupId: GROUP_ID, userId: OWNER_ID }, ownerActor);
  assert.deepEqual(self, { membershipId: MEMBERSHIP_ID, groupRole: 'OWNER' });

  await assert.rejects(
    service.getMembership({ groupId: GROUP_ID, userId: OWNER_ID }, memberActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );

  const deletedDb = {
    group: { findUnique: async () => ({ id: GROUP_ID, status: 'DELETED' }) },
  } as unknown as PrismaClient;
  await assert.rejects(
    new GroupsService(deletedDb, publisher).getMembership({ groupId: GROUP_ID, userId: OWNER_ID }, ownerActor),
    error => appErrorCode(error, GrpcStatusCode.NOT_FOUND),
  );
});

test('listMyGroups and listMembers paginate cleanly and enforce membership', async () => {
  const { publisher } = createFakePublisher();
  const now = new Date('2026-12-23T03:00:00.000Z');
  const db = {
    group: { findUnique: async () => ({ id: GROUP_ID, status: 'ACTIVE' }) },
    groupMembership: {
      findUnique: async () => ({ id: MEMBERSHIP_ID, role: 'OWNER' }),
      findMany: async () => [
        {
          id: MEMBERSHIP_ID,
          userId: OWNER_ID,
          role: 'OWNER',
          createdAt: now,
          user: { profile: { displayName: 'Patteeswaran' } },
          group: {
            id: GROUP_ID,
            name: 'Trip',
            ownerId: OWNER_ID,
            status: 'ACTIVE',
            createdAt: now,
            updatedAt: now,
            _count: { memberships: 2 },
          },
        },
        {
          id: '00000000-0000-4000-8000-000000000101',
          userId: MEMBER_ID,
          role: 'MEMBER',
          createdAt: now,
          user: { profile: { displayName: 'Mithun' } },
          group: {
            id: '00000000-0000-4000-8000-000000000011',
            name: 'Study',
            ownerId: OWNER_ID,
            status: 'ACTIVE',
            createdAt: now,
            updatedAt: now,
            _count: { memberships: 3 },
          },
        },
      ],
    },
  } as unknown as PrismaClient;

  const service = new GroupsService(db, publisher);
  const groupsPage = await service.listMyGroups({ page: { limit: 1 } }, ownerActor);
  assert.equal(groupsPage.groups.length, 1);
  assert.equal(groupsPage.groups[0].name, 'Trip');
  assert.ok(groupsPage.page.nextCursor.length > 0);

  const membersPage = await service.listMembers({ groupId: GROUP_ID, page: { limit: 1 } }, ownerActor);
  assert.equal(membersPage.members.length, 1);
  assert.equal(membersPage.members[0].displayName, 'Patteeswaran');
  assert.ok(membersPage.page.nextCursor.length > 0);
});

test('updateMemberRole restricts to OWNER, rejects assigning OWNER, and updates role with audit', async () => {
  const { publisher } = createFakePublisher();
  let auditAction = '';
  const tx = {
    groupMembership: {
      findUnique: async () => ({ id: MEMBERSHIP_ID, role: 'MEMBER' }),
      update: async ({ data }: { data: { role: string } }) => ({ id: MEMBERSHIP_ID, role: data.role }),
    },
    auditLog: {
      create: async ({ data }: { data: { action: string } }) => {
        auditAction = data.action;
        return { id: 'audit-1' };
      },
    },
  };
  const db = {
    group: { findUnique: async () => ({ id: GROUP_ID, ownerId: OWNER_ID, status: 'ACTIVE' }) },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const service = new GroupsService(db, publisher);
  await assert.rejects(
    service.updateMemberRole({ groupId: GROUP_ID, userId: MEMBER_ID, role: GroupRoleProto.ADMIN }, memberActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );
  await assert.rejects(
    service.updateMemberRole({ groupId: GROUP_ID, userId: MEMBER_ID, role: GroupRoleProto.OWNER }, ownerActor),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );
  await assert.rejects(
    service.updateMemberRole({ groupId: GROUP_ID, userId: OWNER_ID, role: GroupRoleProto.MEMBER }, ownerActor),
    error => appErrorCode(error, GrpcStatusCode.FAILED_PRECONDITION),
  );

  const updated = await service.updateMemberRole(
    { groupId: GROUP_ID, userId: MEMBER_ID, role: GroupRoleProto.ADMIN },
    ownerActor,
  );
  assert.deepEqual(updated, { membershipId: MEMBERSHIP_ID, role: GroupRoleProto.ADMIN });
  assert.equal(auditAction, 'GROUP_MEMBER_ROLE_UPDATED');
});

test('updateGroupState enforces legal transitions, rejects DELETED->ACTIVE, and emits group.deleted', async () => {
  const { publisher, published } = createFakePublisher();
  let statusInDb = 'ACTIVE';
  const tx = {
    group: {
      update: async ({ data }: { data: { status: string } }) => {
        statusInDb = data.status;
        return { id: GROUP_ID, status: statusInDb };
      },
    },
    auditLog: { create: async () => ({ id: 'audit-1' }) },
  };
  const db = {
    group: { findUnique: async () => ({ id: GROUP_ID, ownerId: OWNER_ID, status: statusInDb }) },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const service = new GroupsService(db, publisher);

  await assert.rejects(
    service.updateGroupState({ groupId: GROUP_ID, status: GroupStatusProto.ARCHIVED }, memberActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );

  const archived = await service.updateGroupState({ groupId: GROUP_ID, status: GroupStatusProto.ARCHIVED }, ownerActor);
  assert.equal(archived.status, GroupStatusProto.ARCHIVED);

  const deleted = await service.updateGroupState({ groupId: GROUP_ID, status: GroupStatusProto.DELETED }, adminActor);
  assert.equal(deleted.status, GroupStatusProto.DELETED);
  assert.equal(published[0].name, 'group.deleted');
  assert.deepEqual(published[0].payload, { groupId: GROUP_ID });

  await assert.rejects(
    service.updateGroupState({ groupId: GROUP_ID, status: GroupStatusProto.ACTIVE }, ownerActor),
    error => appErrorCode(error, GrpcStatusCode.FAILED_PRECONDITION),
  );
});

test('removeMember enforces role hierarchy, logs audit, and emits group.member.removed', async () => {
  const { publisher, published } = createFakePublisher();
  let deleted = false;
  const thirdUser = '00000000-0000-4000-8000-000000000003';
  const tx = {
    groupMembership: {
      findUnique: async ({ where }: { where: { groupId_userId: { userId: string } } }) =>
        where.groupId_userId.userId === thirdUser
          ? { id: 'm3', role: 'MEMBER' }
          : { id: MEMBERSHIP_ID, role: 'ADMIN' },
      delete: async () => { deleted = true; },
    },
    auditLog: { create: async () => ({ id: 'audit-1' }) },
  };
  const db = {
    group: { findUnique: async () => ({ id: GROUP_ID, ownerId: OWNER_ID, status: 'ACTIVE' }) },
    groupMembership: {
      findUnique: async ({ where }: { where: { groupId_userId: { userId: string } } }) =>
        where.groupId_userId.userId === OWNER_ID ? { role: 'OWNER' } : { role: 'ADMIN' },
    },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const service = new GroupsService(db, publisher);

  // ADMIN cannot remove another ADMIN
  await assert.rejects(
    service.removeMember({ groupId: GROUP_ID, userId: thirdUser.replace('3', '4') }, memberActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );
  // Cannot remove OWNER
  await assert.rejects(
    service.removeMember({ groupId: GROUP_ID, userId: OWNER_ID }, memberActor),
    error => appErrorCode(error, GrpcStatusCode.FAILED_PRECONDITION),
  );
  // OWNER removes MEMBER cleanly
  const removed = await service.removeMember({ groupId: GROUP_ID, userId: thirdUser }, ownerActor);
  assert.deepEqual(removed, { groupId: GROUP_ID, removedUserId: thirdUser });
  assert.equal(deleted, true);
  assert.equal(published[0].name, 'group.member.removed');
  assert.deepEqual(published[0].payload, { groupId: GROUP_ID, userId: thirdUser });
});

test('transferOwnership requires OWNER, blocks self-transfer, promotes target, and demotes previous owner to ADMIN', async () => {
  const { publisher } = createFakePublisher();
  let newGroupOwner = OWNER_ID;
  const roleUpdates: Array<{ id: string; role: string }> = [];
  const tx = {
    groupMembership: {
      findUnique: async ({ where }: { where: { groupId_userId: { userId: string } } }) =>
        where.groupId_userId.userId === MEMBER_ID ? { id: 'm-new' } : { id: 'm-old' },
      update: async ({ where, data }: { where: { id: string }; data: { role: string } }) => {
        roleUpdates.push({ id: where.id, role: data.role });
        return {};
      },
    },
    group: {
      update: async ({ data }: { data: { ownerId: string } }) => {
        newGroupOwner = data.ownerId;
        return {};
      },
    },
    auditLog: { create: async () => ({ id: 'audit-1' }) },
  };
  const db = {
    group: { findUnique: async () => ({ id: GROUP_ID, ownerId: OWNER_ID, status: 'ACTIVE' }) },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const service = new GroupsService(db, publisher);
  await assert.rejects(
    service.transferOwnership({ groupId: GROUP_ID, newOwnerId: MEMBER_ID }, memberActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );
  await assert.rejects(
    service.transferOwnership({ groupId: GROUP_ID, newOwnerId: OWNER_ID }, ownerActor),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );

  const result = await service.transferOwnership({ groupId: GROUP_ID, newOwnerId: MEMBER_ID }, ownerActor);
  assert.deepEqual(result, { groupId: GROUP_ID, previousOwnerId: OWNER_ID, newOwnerId: MEMBER_ID });
  assert.equal(newGroupOwner, MEMBER_ID);
  assert.deepEqual(roleUpdates, [
    { id: 'm-new', role: 'OWNER' },
    { id: 'm-old', role: 'ADMIN' },
  ]);
});

test('leaveGroup blocks OWNER from leaving and emits group.member.removed for members', async () => {
  const { publisher, published } = createFakePublisher();
  let leftDeleted = false;
  const tx = {
    groupMembership: {
      findUnique: async () => ({ id: MEMBERSHIP_ID, role: 'MEMBER' }),
      delete: async () => { leftDeleted = true; },
    },
    auditLog: { create: async () => ({ id: 'audit-1' }) },
  };
  const db = {
    group: { findUnique: async () => ({ id: GROUP_ID, ownerId: OWNER_ID, status: 'ACTIVE' }) },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const service = new GroupsService(db, publisher);
  await assert.rejects(
    service.leaveGroup({ groupId: GROUP_ID }, ownerActor),
    error => appErrorCode(error, GrpcStatusCode.FAILED_PRECONDITION),
  );

  const result = await service.leaveGroup({ groupId: GROUP_ID }, memberActor);
  assert.deepEqual(result, { groupId: GROUP_ID, left: true });
  assert.equal(leftDeleted, true);
  assert.equal(published[0].name, 'group.member.removed');
  assert.deepEqual(published[0].payload, { groupId: GROUP_ID, userId: MEMBER_ID });
});
