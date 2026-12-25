import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRulesScopeKey, RulesClient, type RulesClientTransport } from '../src/rules-client';
import type { ActorContext } from '../src/metadata';

const actor: ActorContext = {
  userId: '00000000-0000-4000-8000-000000000001',
  roles: ['USER'],
  requestId: '00000000-0000-4000-8000-000000000999',
};

test('buildRulesScopeKey normalizes casing and empty scopes', () => {
  assert.equal(buildRulesScopeKey({}), 'global::global');
  assert.equal(buildRulesScopeKey({ regionId: 'ABC' }), 'abc::global');
  assert.equal(buildRulesScopeKey({ regionId: 'ABC', organizationId: 'XYZ' }), 'abc::xyz');
});

test('RulesClient caches effective rules per scope and invalidates on rules.updated', async () => {
  let fetchCount = 0;
  let nowMs = 1000;
  let maxParticipants = 8;

  const transport: RulesClientTransport = {
    async getEffectiveRules() {
      fetchCount++;
      return {
        rules: [
          { key: 'calls.maxParticipants', valueJson: JSON.stringify(maxParticipants) },
          { key: 'features.calls.enabled', valueJson: 'true' },
        ],
      };
    },
    async checkRule({ key, candidateJson }) {
      return { allowed: key === 'calls.maxParticipants' && Number(candidateJson) <= maxParticipants };
    },
  };

  const client = new RulesClient(transport, { cacheTtlMs: 30_000, now: () => nowMs });

  assert.equal(await client.getInteger('calls.maxParticipants', {}, actor, 4), 8);
  assert.equal(await client.isFeatureEnabled('calls', {}, actor, false), true);
  assert.equal(fetchCount, 1);

  // Trigger propagation invalidation
  maxParticipants = 16;
  client.handleRulesUpdatedEvent();
  assert.equal(await client.getInteger('calls.maxParticipants', {}, actor, 4), 16);
  assert.equal(fetchCount, 2);

  // Advance past TTL to verify expiry refresh
  nowMs += 31_000;
  assert.equal(await client.getInteger('calls.maxParticipants', {}, actor, 4), 16);
  assert.equal(fetchCount, 3);

  assert.equal(await client.checkRule('calls.maxParticipants', 12, {}, actor), true);
  assert.equal(await client.checkRule('calls.maxParticipants', 20, {}, actor), false);
});

test('RulesClient returns fallbacks for missing or malformed rule values', async () => {
  const transport: RulesClientTransport = {
    async getEffectiveRules() {
      return {
        rules: [{ key: 'broken.json', valueJson: '{bad' }],
      };
    },
    async checkRule() {
      return { allowed: true };
    },
  };
  const client = new RulesClient(transport);
  assert.equal(await client.getBoolean('features.media.enabled', {}, actor, false), false);
  assert.equal(await client.getInteger('calls.maxDurationSeconds', {}, actor, 1800), 1800);
});
