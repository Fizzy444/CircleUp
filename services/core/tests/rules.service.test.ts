import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrpcAppError, GrpcStatusCode, type ActorContext, type DomainEvent, type EventPublisher } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { RULE_CATALOGUE, RULE_CATALOGUE_BY_KEY } from '../src/rules/rules.catalogue';
import { RulesService, validateRuleValue } from '../src/rules/rules.service';

const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const REGION_ID = '00000000-0000-4000-8000-000000000010';
const ORG_ID = '00000000-0000-4000-8000-000000000020';
const REQUEST_ID = '00000000-0000-4000-8000-000000000999';
const RULE_VALUE_ID = '00000000-0000-4000-8000-000000000100';
const RULE_VERSION_ID = '00000000-0000-4000-8000-000000000200';

const adminActor: ActorContext = { userId: ADMIN_ID, roles: ['ADMIN'], requestId: REQUEST_ID };
const userActor: ActorContext = { userId: ADMIN_ID, roles: ['USER'], requestId: REQUEST_ID };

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

test('RULE_CATALOGUE defines all 21 unique rules CFG-01 to CFG-21 with valid defaults', () => {
  assert.equal(RULE_CATALOGUE.length, 21);
  const codes = new Set(RULE_CATALOGUE.map(entry => entry.code));
  const keys = new Set(RULE_CATALOGUE.map(entry => entry.key));
  assert.equal(codes.size, 21);
  assert.equal(keys.size, 21);
  for (let i = 1; i <= 21; i++) {
    const expectedCode = `CFG-${String(i).padStart(2, '0')}`;
    assert.ok(codes.has(expectedCode), `Missing ${expectedCode}`);
  }
  for (const entry of RULE_CATALOGUE) {
    assert.doesNotThrow(() => validateRuleValue(entry, entry.defaultValue, REQUEST_ID));
  }
  assert.ok(RULE_CATALOGUE_BY_KEY.has('registration.minAge'));
  assert.ok(RULE_CATALOGUE_BY_KEY.has('calls.maxParticipants'));
  assert.ok(RULE_CATALOGUE_BY_KEY.has('features.location.enabled'));
});

test('getEffectiveRules resolves ORGANIZATION > REGION > GLOBAL > catalogue default', async () => {
  const { publisher } = createFakePublisher();
  const db = {
    ruleValue: {
      findMany: async () => [
        { id: '1', scope: 'GLOBAL', scopeKey: 'global', value: 18, definition: { key: 'registration.minAge', dataType: 'INTEGER' } },
        { id: '2', scope: 'REGION', scopeKey: REGION_ID, value: 16, definition: { key: 'registration.minAge', dataType: 'INTEGER' } },
        { id: '3', scope: 'ORGANIZATION', scopeKey: ORG_ID, value: 21, definition: { key: 'registration.minAge', dataType: 'INTEGER' } },
        { id: '4', scope: 'GLOBAL', scopeKey: 'global', value: 10, definition: { key: 'calls.maxParticipants', dataType: 'INTEGER' } },
        { id: '5', scope: 'REGION', scopeKey: REGION_ID, value: 12, definition: { key: 'calls.maxParticipants', dataType: 'INTEGER' } },
        { id: '6', scope: 'GLOBAL', scopeKey: 'global', value: false, definition: { key: 'features.calls.enabled', dataType: 'BOOLEAN' } },
      ],
    },
  } as unknown as PrismaClient;

  const service = new RulesService(db, publisher);

  const globalRes = await service.getEffectiveRules({}, userActor);
  const globalMap = new Map(globalRes.rules.map(r => [r.key, JSON.parse(r.valueJson)]));
  assert.equal(globalMap.get('registration.minAge'), 18);
  assert.equal(globalMap.get('calls.maxParticipants'), 10);
  assert.equal(globalMap.get('features.calls.enabled'), false);
  assert.equal(globalMap.get('groups.maxSize'), 50); // catalogue default

  const orgRes = await service.getEffectiveRules({ regionId: REGION_ID, organizationId: ORG_ID }, userActor);
  const orgMap = new Map(orgRes.rules.map(r => [r.key, JSON.parse(r.valueJson)]));
  assert.equal(orgMap.get('registration.minAge'), 21); // org overrides region & global
  assert.equal(orgMap.get('calls.maxParticipants'), 12); // region overrides global
  assert.equal(orgMap.get('features.calls.enabled'), false); // falls back to global
});

test('checkRule evaluates MIN, MAX, and BOOLEAN rules accurately', async () => {
  const { publisher } = createFakePublisher();
  const db = {
    ruleValue: {
      findMany: async () => [
        { id: '1', scope: 'GLOBAL', scopeKey: 'global', value: 18, definition: { key: 'registration.minAge', dataType: 'INTEGER' } },
        { id: '2', scope: 'GLOBAL', scopeKey: 'global', value: 8, definition: { key: 'calls.maxParticipants', dataType: 'INTEGER' } },
        { id: '3', scope: 'GLOBAL', scopeKey: 'global', value: false, definition: { key: 'features.location.enabled', dataType: 'BOOLEAN' } },
      ],
    },
  } as unknown as PrismaClient;

  const service = new RulesService(db, publisher);

  assert.deepEqual(await service.checkRule({ key: 'registration.minAge', candidateJson: '18' }, userActor), { allowed: true });
  assert.deepEqual(await service.checkRule({ key: 'registration.minAge', candidateJson: '17' }, userActor), { allowed: false });
  assert.deepEqual(await service.checkRule({ key: 'calls.maxParticipants', candidateJson: '8' }, userActor), { allowed: true });
  assert.deepEqual(await service.checkRule({ key: 'calls.maxParticipants', candidateJson: '9' }, userActor), { allowed: false });
  assert.deepEqual(await service.checkRule({ key: 'features.location.enabled', candidateJson: 'true' }, userActor), { allowed: false });
  assert.deepEqual(await service.checkRule({ key: 'features.calls.enabled', candidateJson: 'true' }, userActor), { allowed: true });
});

test('updateRule enforces ADMIN role, validation bounds, and paired min/max checks', async () => {
  const { publisher } = createFakePublisher();
  const db = {
    ruleValue: { findMany: async () => [] },
  } as unknown as PrismaClient;
  const service = new RulesService(db, publisher);

  await assert.rejects(
    service.updateRule({ key: 'calls.maxParticipants', scope: 'GLOBAL', scopeKey: 'global', valueJson: '10' }, userActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );
  await assert.rejects(
    service.updateRule({ key: 'calls.maxParticipants', scope: 'GLOBAL', scopeKey: 'bad', valueJson: '10' }, adminActor),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );
  await assert.rejects(
    service.updateRule({ key: 'calls.maxParticipants', scope: 'GLOBAL', scopeKey: 'global', valueJson: '999' }, adminActor),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );
  await assert.rejects(
    service.updateRule({ key: 'groups.minSize', scope: 'GLOBAL', scopeKey: 'global', valueJson: '80' }, adminActor),
    error => appErrorCode(error, GrpcStatusCode.INVALID_ARGUMENT),
  );
});

test('updateRule writes RuleValue, RuleVersion, AuditLog atomically and publishes rules.updated', async () => {
  const { publisher, published } = createFakePublisher();
  let auditCreated = false;
  const tx = {
    ruleDefinition: { upsert: async () => ({ id: 'def-1', key: 'calls.maxParticipants' }) },
    ruleValue: {
      findUnique: async () => null,
      create: async () => ({ id: RULE_VALUE_ID }),
    },
    ruleVersion: {
      create: async () => ({ id: RULE_VERSION_ID, version: 1 }),
    },
    auditLog: {
      create: async () => {
        auditCreated = true;
        return { id: 'audit-1' };
      },
    },
  };
  const db = {
    ruleValue: { findMany: async () => [] },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const result = await new RulesService(db, publisher).updateRule(
    { key: 'calls.maxParticipants', scope: 'GLOBAL', scopeKey: 'global', valueJson: '12' },
    adminActor,
  );

  assert.deepEqual(result, { ruleValueId: RULE_VALUE_ID, ruleVersionId: RULE_VERSION_ID, version: 1 });
  assert.equal(auditCreated, true);
  assert.equal(published.length, 1);
  assert.equal(published[0].name, 'rules.updated');
  assert.deepEqual(published[0].payload, { ruleId: RULE_VALUE_ID, versionId: RULE_VERSION_ID });
});

test('updateRule rejects stale expectedVersion with ABORTED', async () => {
  const { publisher } = createFakePublisher();
  const tx = {
    ruleDefinition: { upsert: async () => ({ id: 'def-1', key: 'calls.maxParticipants' }) },
    ruleValue: {
      findUnique: async () => ({ id: RULE_VALUE_ID, versions: [{ version: 3 }] }),
    },
  };
  const db = {
    ruleValue: { findMany: async () => [] },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  await assert.rejects(
    new RulesService(db, publisher).updateRule(
      { key: 'calls.maxParticipants', scope: 'GLOBAL', scopeKey: 'global', valueJson: '10', expectedVersion: 2 },
      adminActor,
    ),
    error => appErrorCode(error, GrpcStatusCode.ABORTED),
  );
});
