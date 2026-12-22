import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrpcAppError, GrpcStatusCode, type ActorContext, type DomainEvent, type EventPublisher } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { RulesCacheService } from '../src/rules/rules-cache.service';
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

test('RulesCacheService invalidates strictly by scope hierarchy', () => {
  const cache = new RulesCacheService();
  cache.set(new Map([['calls.maxParticipants', 8]]), undefined, undefined, 1000);
  cache.set(new Map([['calls.maxParticipants', 10]]), REGION_ID, undefined, 1000);
  cache.set(new Map([['calls.maxParticipants', 12]]), REGION_ID, ORG_ID, 1000);

  cache.invalidate('ORGANIZATION', ORG_ID);
  assert.equal(cache.get(REGION_ID, ORG_ID, 2000), undefined);
  assert.equal(cache.get(REGION_ID, undefined, 2000)?.get('calls.maxParticipants'), 10);
  assert.equal(cache.get(undefined, undefined, 2000)?.get('calls.maxParticipants'), 8);

  cache.invalidate('REGION', REGION_ID);
  assert.equal(cache.get(REGION_ID, undefined, 2000), undefined);
  assert.equal(cache.get(undefined, undefined, 2000)?.get('calls.maxParticipants'), 8);

  cache.invalidate('GLOBAL', 'global');
  assert.equal(cache.get(undefined, undefined, 2000), undefined);
});

test('listRuleVersions enforces RBAC and paginates version history descending', async () => {
  const { publisher } = createFakePublisher();
  const now = new Date('2026-12-22T06:00:00.000Z');
  const db = {
    ruleValue: { findFirst: async () => ({ id: RULE_VALUE_ID }) },
    ruleVersion: {
      findMany: async () => [
        { id: 'v3', ruleValueId: RULE_VALUE_ID, version: 3, value: 16, changedById: ADMIN_ID, createdAt: now },
        { id: 'v2', ruleValueId: RULE_VALUE_ID, version: 2, value: 12, changedById: ADMIN_ID, createdAt: now },
      ],
    },
  } as unknown as PrismaClient;

  const service = new RulesService(db, publisher);

  await assert.rejects(
    service.listRuleVersions({ key: 'calls.maxParticipants', scope: 'GLOBAL', scopeKey: 'global' }, userActor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );

  const page = await service.listRuleVersions(
    { key: 'calls.maxParticipants', scope: 'GLOBAL', scopeKey: 'global', page: { limit: 1 } },
    adminActor,
  );
  assert.equal(page.versions.length, 1);
  assert.equal(page.versions[0].version, 3);
  assert.ok(page.page.nextCursor.length > 0);
});

test('rollbackRule appends immutable version, writes audit log, invalidates cache, and publishes event', async () => {
  const { publisher, published } = createFakePublisher();
  const cache = new RulesCacheService();
  cache.set(new Map([['calls.maxParticipants', 16]]), undefined, undefined);

  let auditAction = '';
  let createdVersionNumber = 0;
  const tx = {
    ruleValue: {
      findFirst: async () => ({ id: RULE_VALUE_ID, versions: [{ version: 2 }] }),
      update: async () => ({ id: RULE_VALUE_ID }),
    },
    ruleVersion: {
      findUnique: async () => ({ id: 'v1', ruleValueId: RULE_VALUE_ID, version: 1, value: 8 }),
      create: async ({ data }: { data: { version: number } }) => {
        createdVersionNumber = data.version;
        return { id: RULE_VERSION_ID, version: data.version };
      },
    },
    auditLog: {
      create: async ({ data }: { data: { action: string } }) => {
        auditAction = data.action;
        return { id: 'audit-1' };
      },
    },
  };
  const db = {
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient;

  const result = await new RulesService(db, publisher, cache).rollbackRule(
    { key: 'calls.maxParticipants', scope: 'GLOBAL', scopeKey: 'global', targetVersion: 1, expectedVersion: 2 },
    adminActor,
  );

  assert.equal(createdVersionNumber, 3);
  assert.equal(result.version, 3);
  assert.equal(result.rolledBackFromVersion, 2);
  assert.equal(result.valueJson, '8');
  assert.equal(auditAction, 'RULE_ROLLED_BACK');
  assert.equal(cache.get(), undefined);
  assert.equal(published[0].name, 'rules.updated');
});

test('getEffectiveConfiguration returns deterministic version, supports conditional polling, and changes on update', async () => {
  const { publisher } = createFakePublisher();
  let callCap = 8;
  let updatedAt = new Date('2026-12-22T10:00:00.000Z');
  const db = {
    ruleValue: {
      findMany: async () => [
        {
          id: '1',
          scope: 'GLOBAL',
          scopeKey: 'global',
          value: callCap,
          updatedAt,
          definition: { key: 'calls.maxParticipants', dataType: 'INTEGER' },
        },
      ],
    },
  } as unknown as PrismaClient;

  const service = new RulesService(db, publisher);

  // 1. Initial fetch returns full effective config + version/ETag/poll interval
  const initial = await service.getEffectiveConfiguration({}, userActor);
  assert.equal(initial.notModified, false);
  assert.equal(initial.rules.length, 21);
  assert.ok(initial.version.version.startsWith('cfg-'));
  assert.ok(initial.version.etag.startsWith('"cfg-'));
  assert.equal(initial.pollIntervalMs, 60_000);

  // 2. Conditional fetch with matching ETag returns notModified and empty rules payload
  const byEtag = await service.getEffectiveConfiguration(
    { conditional: { ifNoneMatch: initial.version.etag } },
    userActor,
  );
  assert.equal(byEtag.notModified, true);
  assert.equal(byEtag.rules.length, 0);

  // 3. Conditional fetch with matching version returns notModified
  const byVersion = await service.getEffectiveConfiguration(
    { conditional: { ifVersion: initial.version.version } },
    userActor,
  );
  assert.equal(byVersion.notModified, true);
  assert.equal(byVersion.rules.length, 0);

  // 4. Conditional fetch with ifModifiedSince >= updatedAt returns notModified
  const byTime = await service.getEffectiveConfiguration(
    { conditional: { ifModifiedSince: { seconds: Math.floor(updatedAt.getTime() / 1000), nanos: 0 } } },
    userActor,
  );
  assert.equal(byTime.notModified, true);

  // 5. After a rule change, version/ETag changes and polling client gets fresh rules
  callCap = 12;
  updatedAt = new Date('2026-12-22T10:05:00.000Z');
  const changed = await service.getEffectiveConfiguration(
    { conditional: { ifNoneMatch: initial.version.etag, ifVersion: initial.version.version } },
    userActor,
  );
  assert.equal(changed.notModified, false);
  assert.notEqual(changed.version.version, initial.version.version);
  assert.equal(changed.rules.length, 21);
  const changedMap = new Map(changed.rules.map(r => [r.key, JSON.parse(r.valueJson)]));
  assert.equal(changedMap.get('calls.maxParticipants'), 12);
});
