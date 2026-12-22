import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EVENT_BUS_DEFAULT_PREFIX,
  EVENT_NAMES,
  EVENT_ROUTING_TABLE,
  SERVICE_NAMES,
  assertDomainEvent,
  createDomainEvent,
  getDeadLetterQueueName,
  getEventQueueName,
  getEventsForConsumer,
  isDomainEvent,
  isDomainEventName,
  isServiceName,
  validateDomainEvent,
} from '../src';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';
const REQ_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EVT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('createDomainEvent builds valid normalized v1 envelopes', () => {
  const event = createDomainEvent(
    'group.member.joined',
    { groupId: ID_1.toUpperCase(), userId: ID_2.toUpperCase() },
    { eventId: EVT_ID.toUpperCase(), requestId: REQ_ID.toUpperCase(), occurredAt: '2026-12-22T03:00:00.000Z' },
  );

  assert.deepEqual(event, {
    name: 'group.member.joined',
    version: 1,
    eventId: EVT_ID,
    requestId: REQ_ID,
    occurredAt: '2026-12-22T03:00:00.000Z',
    payload: { groupId: ID_1, userId: ID_2 },
  });
  assert.equal(isDomainEvent(event), true);
  assert.equal(assertDomainEvent(event), event);
});

test('all documented event names validate and reject malformed payloads', () => {
  const samples = [
    createDomainEvent('user.created', { userId: ID_1 }),
    createDomainEvent('group.member.joined', { groupId: ID_1, userId: ID_2 }),
    createDomainEvent('group.member.removed', { groupId: ID_1, userId: ID_2 }),
    createDomainEvent('group.deleted', { groupId: ID_1 }),
    createDomainEvent('rules.updated', { ruleId: ID_1, versionId: ID_2 }),
    createDomainEvent('call.started', { callId: ID_1, groupId: ID_2 }),
    createDomainEvent('call.ended', { callId: ID_1, groupId: ID_2 }),
    createDomainEvent('media.upload.completed', { assetId: ID_1, groupId: ID_2, uploaderId: ID_3 }),
    createDomainEvent('event.created', { eventId: ID_1, groupId: ID_2 }),
    createDomainEvent('event.cancelled', { eventId: ID_1, groupId: ID_2 }),
    createDomainEvent('notification.requested', {
      userId: ID_1,
      templateKey: '  group.invited  ',
      deduplicationKey: 'invite-123',
    }),
  ];

  assert.equal(samples.length, EVENT_NAMES.length);
  for (const sample of samples) {
    assert.equal(isDomainEventName(sample.name), true);
    assert.equal(isDomainEvent(sample), true);
  }
  const notification = samples.at(-1)!;
  assert.equal(notification.name, 'notification.requested');
  if (notification.name === 'notification.requested') {
    assert.equal(notification.payload.templateKey, 'group.invited');
  }

  assert.match(validateDomainEvent({ ...samples[0], version: 2 }) ?? '', /version/);
  assert.match(validateDomainEvent({ ...samples[0], eventId: 'bad' }) ?? '', /eventId/);
  assert.match(validateDomainEvent({ ...samples[0], requestId: 'bad' }) ?? '', /requestId/);
  assert.match(validateDomainEvent({ ...samples[0], occurredAt: '2026-12-22 10:00:00' }) ?? '', /occurredAt/);
  assert.match(validateDomainEvent({ ...samples[0], name: 'unknown.event' }) ?? '', /Unknown/);
  assert.throws(() => createDomainEvent('user.created', { userId: 'not-a-uuid' }));
  assert.throws(() =>
    createDomainEvent('notification.requested', {
      userId: ID_1,
      templateKey: '   ',
      deduplicationKey: 'dedup',
    }),
  );
});

test('routing table and queue naming helpers stay consistent with service ownership', () => {
  for (const name of EVENT_NAMES) {
    const targets = EVENT_ROUTING_TABLE[name];
    assert.ok(targets.length > 0, `expected at least one consumer for ${name}`);
    for (const target of targets) {
      assert.equal(isServiceName(target), true);
      assert.ok(SERVICE_NAMES.includes(target));
    }
  }

  assert.equal(getEventQueueName('notifications'), `${EVENT_BUS_DEFAULT_PREFIX}.notifications`);
  assert.equal(getDeadLetterQueueName('notifications'), `${EVENT_BUS_DEFAULT_PREFIX}.notifications.dlq`);
  assert.equal(getEventQueueName('core', 'staging-events'), 'staging-events.core');
  assert.throws(() => getEventQueueName('core', 'invalid prefix!'));

  const notificationEvents = getEventsForConsumer('notifications');
  assert.ok(notificationEvents.includes('user.created'));
  assert.ok(notificationEvents.includes('notification.requested'));
  assert.ok(!notificationEvents.includes('group.deleted'));
});
