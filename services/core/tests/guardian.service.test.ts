import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrpcAppError, GrpcStatusCode, type ActorContext, type DomainEvent, type EventPublisher } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { GuardianService } from '../src/guardian/guardian.service';
import { ConsentScopeProto, GuardianLinkStatusProto } from '../src/guardian/guardian.types';

const PARENT_ID = '00000000-0000-4000-8000-000000000001';
const WARD_ID = '00000000-0000-4000-8000-000000000002';
const STRANGER_ID = '00000000-0000-4000-8000-000000000003';
const LINK_ID = '00000000-0000-4000-8000-000000000100';
const CONSENT_ID = '00000000-0000-4000-8000-000000000200';
const REQUEST_ID = '00000000-0000-4000-8000-000000000999';

const parentActor: ActorContext = { userId: PARENT_ID, roles: ['USER'], requestId: REQUEST_ID };
const wardActor: ActorContext = { userId: WARD_ID, roles: ['USER'], requestId: REQUEST_ID };
const strangerActor: ActorContext = { userId: STRANGER_ID, roles: ['USER'], requestId: REQUEST_ID };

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

test('requestGuardianLink requires adult guardian, blocks self-link, and notifies parent', async () => {
  const { publisher, published } = createFakePublisher();
  const now = new Date();
  const adultDob = new Date('1980-01-01T00:00:00.000Z');
  const minorDob = new Date();
  minorDob.setUTCFullYear(minorDob.getUTCFullYear() - 15);

  const tx = {
    guardianLink: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: LINK_ID,
        ...data,
        verifiedAt: null,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      }),
    },
    auditLog: { create: async () => ({ id: 'a1' }) },
  };
  const makeDb = (dob: Date) =>
    ({
      user: { findUnique: async () => ({ id: PARENT_ID, status: 'ACTIVE', dateOfBirth: dob }) },
      guardianLink: { findUnique: async () => null },
      $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
    }) as unknown as PrismaClient;

  await assert.rejects(
    new GuardianService(makeDb(adultDob), publisher).requestGuardianLink(
      { guardianUserId: PARENT_ID, relationship: 'PARENT' },
      parentActor,
    ),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );
  await assert.rejects(
    new GuardianService(makeDb(minorDob), publisher).requestGuardianLink(
      { guardianUserId: PARENT_ID, relationship: 'PARENT' },
      wardActor,
    ),
    error => appErrorCode(error, GrpcStatusCode.FAILED_PRECONDITION),
  );

  const result = await new GuardianService(makeDb(adultDob), publisher).requestGuardianLink(
    { guardianUserId: PARENT_ID, relationship: 'parent' },
    wardActor,
  );
  assert.equal(result.link.status, GuardianLinkStatusProto.PENDING);
  assert.equal(result.link.relationship, 'PARENT');
  assert.equal(published[0].name, 'notification.requested');
});

test('respondGuardianLink and revokeGuardianLink enforce authorization and cascade consent revocation', async () => {
  const { publisher } = createFakePublisher();
  const now = new Date();
  let consentRevoked = false;
  let linkStatus: 'PENDING' | 'ACTIVE' | 'DECLINED' | 'REVOKED' = 'PENDING';
  const baseRow = () => ({
    id: LINK_ID,
    guardianUserId: PARENT_ID,
    wardUserId: WARD_ID,
    status: linkStatus,
    requestedById: WARD_ID,
    relationship: 'PARENT',
    verifiedAt: linkStatus === 'ACTIVE' ? now : null,
    revokedAt: linkStatus === 'REVOKED' ? now : null,
    createdAt: now,
    updatedAt: now,
  });

  const tx = {
    guardianLink: {
      update: async ({ data }: { data: { status: typeof linkStatus } }) => {
        linkStatus = data.status;
        return baseRow();
      },
    },
    consentRecord: {
      updateMany: async () => {
        consentRevoked = true;
        return { count: 1 };
      },
    },
    auditLog: { create: async () => ({ id: 'a1' }) },
  };
  const db = {
    guardianLink: { findUnique: async () => baseRow() },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const service = new GuardianService(db, publisher);

  await assert.rejects(
    service.respondGuardianLink({ linkId: LINK_ID, accept: true }, wardActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );
  const accepted = await service.respondGuardianLink({ linkId: LINK_ID, accept: true }, parentActor);
  assert.equal(accepted.link.status, GuardianLinkStatusProto.ACTIVE);

  await assert.rejects(
    service.revokeGuardianLink({ linkId: LINK_ID }, strangerActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );
  const revoked = await service.revokeGuardianLink({ linkId: LINK_ID }, wardActor);
  assert.equal(revoked.link.status, GuardianLinkStatusProto.REVOKED);
  assert.equal(consentRevoked, true);
});

test('recordConsent and checkGuardianRelationship validate active links and latest consent scope', async () => {
  const { publisher } = createFakePublisher();
  const now = new Date();
  const tx = {
    consentRecord: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: CONSENT_ID,
        ...data,
        recordedAt: now,
        revokedAt: null,
      }),
    },
    auditLog: { create: async () => ({ id: 'a1' }) },
  };
  const db = {
    guardianLink: {
      findUnique: async () => ({ id: LINK_ID, guardianUserId: PARENT_ID, wardUserId: WARD_ID, status: 'ACTIVE' }),
    },
    consentRecord: {
      findFirst: async () => ({ granted: true, revokedAt: null }),
    },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const service = new GuardianService(db, publisher);

  await assert.rejects(
    service.recordConsent({ linkId: LINK_ID, scope: ConsentScopeProto.LOCATION, granted: true, policyVersion: 'v1' }, wardActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );

  const consent = await service.recordConsent(
    { linkId: LINK_ID, scope: ConsentScopeProto.LOCATION, granted: true, policyVersion: '2026.1' },
    parentActor,
  );
  assert.equal(consent.consent.granted, true);
  assert.equal(consent.consent.scope, ConsentScopeProto.LOCATION);

  const check = await service.checkGuardianRelationship(
    { guardianUserId: PARENT_ID, wardUserId: WARD_ID, requiredScope: ConsentScopeProto.LOCATION },
    parentActor,
  );
  assert.deepEqual(check, { isGuardian: true, hasConsent: true, linkId: LINK_ID });
});
