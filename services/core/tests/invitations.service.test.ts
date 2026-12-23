import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrpcAppError, GrpcStatusCode, type ActorContext, type DomainEvent, type EventPublisher } from '@circleup/common';
import { Prisma, PrismaClient } from '../generated/prisma';
import { GroupRoleProto } from '../src/groups/groups.types';
import {
  hashInviteToken,
  InvitationsService,
  InviteChannelProto,
  normalizeAndValidateDestination,
} from '../src/invitations/invitations.service';
import type { RulesService } from '../src/rules/rules.service';

const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const JOINER_ID = '00000000-0000-4000-8000-000000000002';
const GROUP_ID = '00000000-0000-4000-8000-000000000010';
const INVITE_ID = '00000000-0000-4000-8000-000000000100';
const MEMBERSHIP_ID = '00000000-0000-4000-8000-000000000200';
const REGION_ID = '00000000-0000-4000-8000-000000000050';
const REQUEST_ID = '00000000-0000-4000-8000-000000000999';

const adminActor: ActorContext = { userId: ADMIN_ID, roles: ['USER'], requestId: REQUEST_ID };
const joinerActor: ActorContext = { userId: JOINER_ID, roles: ['USER'], requestId: REQUEST_ID };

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

function createFakeRules(overrides: Record<string, number> = {}): RulesService {
  const values = new Map<string, Prisma.JsonValue>([
    ['groups.joinMinAge', 13],
    ['groups.maxSize', 50],
    ['groups.inviteExpirySeconds', 604800],
    ['groups.inviteMaxUses', 25],
    ...Object.entries(overrides),
  ]);
  return {
    async resolveEffectiveMap() {
      return values;
    },
  } as unknown as RulesService;
}

function appErrorCode(error: unknown, code: number): boolean {
  return error instanceof GrpcAppError && error.code === code;
}

test('inviteMember enforces OWNER/ADMIN role and stores only SHA-256 hash of generated token', async () => {
  const { publisher } = createFakePublisher();
  let storedTokenHash = '';
  const expiresAt = new Date(Date.now() + 3600 * 1000);
  const tx = {
    groupInvitation: {
      create: async ({ data }: { data: { tokenHash: string } }) => {
        storedTokenHash = data.tokenHash;
        return { id: INVITE_ID, expiresAt };
      },
    },
    auditLog: { create: async () => ({ id: 'audit-1' }) },
  };
  const db = {
    group: { findUnique: async () => ({ id: GROUP_ID, status: 'ACTIVE' }) },
    groupMembership: { findUnique: async () => ({ role: 'ADMIN' }) },
    user: { findUnique: async () => ({ regionId: REGION_ID, organizationId: null }) },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const result = await new InvitationsService(db, createFakeRules(), publisher).inviteMember(
    { groupId: GROUP_ID, usageLimit: 5, expiresAt: { seconds: Math.floor(expiresAt.getTime() / 1000), nanos: 0 } },
    adminActor,
  );

  assert.equal(result.invitationId, INVITE_ID);
  assert.ok(result.inviteToken.length >= 32);
  assert.notEqual(storedTokenHash, result.inviteToken);
  assert.equal(storedTokenHash, hashInviteToken(result.inviteToken));

  const memberDb = {
    group: { findUnique: async () => ({ id: GROUP_ID, status: 'ACTIVE' }) },
    groupMembership: { findUnique: async () => ({ role: 'MEMBER' }) },
  } as unknown as PrismaClient;
  await assert.rejects(
    new InvitationsService(memberDb, createFakeRules(), publisher).inviteMember({ groupId: GROUP_ID, usageLimit: 1 }, joinerActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );
});

test('acceptInvitation enforces join age, capacity, expiry, and atomic quota consumption', async () => {
  const { publisher, published } = createFakePublisher();
  const futureExpiry = new Date(Date.now() + 3600 * 1000);
  const adultDob = new Date('1998-05-01T00:00:00.000Z');
  const childDob = new Date();
  childDob.setUTCFullYear(childDob.getUTCFullYear() - 10);

  const tx = {
    groupMembership: {
      count: async () => 2,
      create: async () => ({ id: MEMBERSHIP_ID, role: 'MEMBER' }),
    },
    groupInvitation: { updateMany: async () => ({ count: 1 }) },
    auditLog: { create: async () => ({ id: 'audit-1' }) },
  };
  const baseDb = (dob: Date, overrides: Record<string, unknown> = {}) =>
    ({
      groupInvitation: {
        findUnique: async () => ({
          id: INVITE_ID,
          groupId: GROUP_ID,
          expiresAt: futureExpiry,
          usageLimit: 5,
          usageCount: 0,
          group: { id: GROUP_ID, status: 'ACTIVE' },
          ...overrides,
        }),
      },
      user: { findUnique: async () => ({ id: JOINER_ID, status: 'ACTIVE', dateOfBirth: dob, regionId: REGION_ID, organizationId: null }) },
      groupMembership: { findUnique: async () => null },
      $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
    }) as unknown as PrismaClient;

  // Underage rejected
  await assert.rejects(
    new InvitationsService(baseDb(childDob), createFakeRules({ 'groups.joinMinAge': 13 }), publisher).acceptInvitation(
      { token: 'a'.repeat(32) },
      joinerActor,
    ),
    error => appErrorCode(error, GrpcStatusCode.FAILED_PRECONDITION),
  );

  // Full group rejected
  await assert.rejects(
    new InvitationsService(baseDb(adultDob), createFakeRules({ 'groups.maxSize': 2 }), publisher).acceptInvitation(
      { token: 'a'.repeat(32) },
      joinerActor,
    ),
    error => appErrorCode(error, GrpcStatusCode.RESOURCE_EXHAUSTED),
  );

  // Expired invite rejected
  await assert.rejects(
    new InvitationsService(baseDb(adultDob, { expiresAt: new Date(Date.now() - 1000) }), createFakeRules(), publisher).acceptInvitation(
      { token: 'a'.repeat(32) },
      joinerActor,
    ),
    error => appErrorCode(error, GrpcStatusCode.FAILED_PRECONDITION),
  );

  // Valid join succeeds and emits group.member.joined
  const joined = await new InvitationsService(baseDb(adultDob), createFakeRules(), publisher).acceptInvitation(
    { token: 'a'.repeat(32) },
    joinerActor,
  );
  assert.deepEqual(joined, { groupId: GROUP_ID, membershipId: MEMBERSHIP_ID, role: GroupRoleProto.MEMBER });
  assert.equal(published[0].name, 'group.member.joined');
  assert.deepEqual(published[0].payload, { groupId: GROUP_ID, userId: JOINER_ID });
});

test('declineInvitation records audit without consuming usage limit and revokeInvitation checks permissions', async () => {
  const { publisher } = createFakePublisher();
  let declinedAudit = false;
  let deletedInvite = false;
  const tx = {
    groupInvitation: { delete: async () => { deletedInvite = true; } },
    auditLog: { create: async () => ({ id: 'audit-1' }) },
  };
  const db = {
    groupInvitation: {
      findUnique: async () => ({ id: INVITE_ID, groupId: GROUP_ID, createdById: ADMIN_ID, expiresAt: new Date(Date.now() + 3600 * 1000) }),
    },
    groupMembership: { findUnique: async () => ({ role: 'MEMBER' }) },
    auditLog: {
      create: async () => {
        declinedAudit = true;
        return { id: 'audit-1' };
      },
    },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const service = new InvitationsService(db, createFakeRules(), publisher);
  const declined = await service.declineInvitation({ token: 'b'.repeat(32) }, joinerActor);
  assert.deepEqual(declined, { declined: true, groupId: GROUP_ID });
  assert.equal(declinedAudit, true);

  await assert.rejects(
    service.revokeInvitation({ invitationId: INVITE_ID }, joinerActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );
  const revoked = await service.revokeInvitation({ invitationId: INVITE_ID }, adminActor);
  assert.deepEqual(revoked, { invitationId: INVITE_ID });
  assert.equal(deletedInvite, true);
});

test('inviteMemberByContact validates email/phone, masks PII in audit logs, and queues notification for existing user', async () => {
  assert.deepEqual(normalizeAndValidateDestination('EMAIL', ' Alice.Smith@Example.com ', REQUEST_ID), {
    normalized: 'alice.smith@example.com',
    masked: 'a***h@example.com',
  });
  assert.deepEqual(normalizeAndValidateDestination('SMS', '+91 98765-43210', REQUEST_ID), {
    normalized: '+919876543210',
    masked: '+91******3210',
  });
  assert.throws(
    () => normalizeAndValidateDestination('EMAIL', 'not-an-email', REQUEST_ID),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );
  assert.throws(
    () => normalizeAndValidateDestination('SMS', '98765', REQUEST_ID),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );

  const { publisher, published } = createFakePublisher();
  let capturedAuditDetails: Record<string, unknown> | undefined;
  let storedUsageLimit = 0;
  const expiresAt = new Date(Date.now() + 3600 * 1000);
  const tx = {
    groupInvitation: {
      create: async ({ data }: { data: { usageLimit: number } }) => {
        storedUsageLimit = data.usageLimit;
        return { id: INVITE_ID, expiresAt };
      },
    },
    auditLog: {
      create: async ({ data }: { data: { details: Record<string, unknown> } }) => {
        capturedAuditDetails = data.details;
        return { id: 'audit-1' };
      },
    },
  };
  const db = {
    group: { findUnique: async () => ({ id: GROUP_ID, status: 'ACTIVE' }) },
    groupMembership: { findUnique: async () => ({ role: 'OWNER' }) },
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) =>
        where.email === 'friend@example.com'
          ? { id: JOINER_ID }
          : { regionId: REGION_ID, organizationId: null },
    },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const result = await new InvitationsService(db, createFakeRules(), publisher).inviteMemberByContact(
    { groupId: GROUP_ID, channel: InviteChannelProto.EMAIL, destination: 'Friend@Example.com' },
    adminActor,
  );

  assert.equal(storedUsageLimit, 1);
  assert.equal(result.maskedDestination, 'f***d@example.com');
  assert.equal(result.deliveryQueued, true);
  assert.equal(capturedAuditDetails?.maskedDestination, 'f***d@example.com');
  assert.equal(JSON.stringify(capturedAuditDetails).includes('friend@example.com'), false);
  assert.equal(published[0].name, 'notification.requested');
  assert.deepEqual(published[0].payload, {
    userId: JOINER_ID,
    templateKey: 'group.invitation.email',
    deduplicationKey: `group-invite:${INVITE_ID}`,
  });
});
