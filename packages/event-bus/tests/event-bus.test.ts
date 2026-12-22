import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UnrecoverableError, type JobsOptions } from 'bullmq';
import { createDomainEvent, getDeadLetterQueueName, getEventQueueName, type DeadLetterRecord } from '@circleup/common';
import {
  BullMqEventConsumer,
  BullMqEventPublisher,
  InMemoryEventDeduplicationStore,
  InMemoryEventPublisher,
  NonRetryableEventError,
  RedisEventDeduplicationStore,
  sanitizeErrorReason,
  toBullMqConnection,
  type EventQueueLike,
  type RedisKeyValueClient,
} from '../src';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const REQ_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EVT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

class FakeQueue implements EventQueueLike {
  public readonly jobs: Array<{ name: string; data: unknown; opts?: JobsOptions }> = [];
  public closed = false;

  async add(name: string, data: unknown, opts?: JobsOptions): Promise<void> {
    this.jobs.push({ name, data, opts });
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

class FakeRedisClient implements RedisKeyValueClient {
  private readonly store = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async set(
    key: string,
    value: string,
    _expiryMode: 'EX',
    _ttlSeconds: number,
    condition?: 'NX',
  ): Promise<'OK' | null> {
    if (condition === 'NX' && this.store.has(key)) {
      return null;
    }
    this.store.set(key, value);
    return 'OK';
  }

  async del(key: string): Promise<number> {
    return this.store.delete(key) ? 1 : 0;
  }
}

test('toBullMqConnection sets maxRetriesPerRequest: null and preserves auth/TLS', () => {
  const conn = toBullMqConnection({
    host: 'redis.local',
    port: 6380,
    username: 'default',
    password: 'secret',
    db: 3,
    tls: true,
  });

  assert.deepEqual(conn, {
    host: 'redis.local',
    port: 6380,
    username: 'default',
    password: 'secret',
    db: 3,
    tls: {},
    maxRetriesPerRequest: null,
  });
});

test('BullMqEventPublisher validates events, fans out per routing table, and uses colon-free jobIds', async () => {
  const queues = new Map<string, FakeQueue>();
  const publisher = new BullMqEventPublisher({
    connection: { host: '127.0.0.1', port: 6379, maxRetriesPerRequest: null },
    prefix: 'test-events',
    defaultAttempts: 4,
    defaultBackoffDelayMs: 500,
    queueFactory: name => {
      const queue = new FakeQueue();
      queues.set(name, queue);
      return queue;
    },
  });

  const event = createDomainEvent(
    'group.member.removed',
    { groupId: ID_1, userId: ID_2 },
    { eventId: EVT_ID, requestId: REQ_ID },
  );

  const result = await publisher.publish(event);
  assert.deepEqual(result.queues.sort(), [
    getEventQueueName('calls', 'test-events'),
    getEventQueueName('location', 'test-events'),
    getEventQueueName('notifications', 'test-events'),
  ]);

  for (const queueName of result.queues) {
    const queue = queues.get(queueName)!;
    assert.equal(queue.jobs.length, 1);
    assert.equal(queue.jobs[0].name, 'group.member.removed');
    assert.equal(queue.jobs[0].opts?.jobId, EVT_ID);
    assert.equal(queue.jobs[0].opts?.jobId?.includes(':'), false);
    assert.equal(queue.jobs[0].opts?.attempts, 4);
    assert.deepEqual(queue.jobs[0].opts?.backoff, { type: 'exponential', delay: 500 });
  }

  await publisher.publish(event, { targets: ['notifications', 'notifications'], delayMs: 2500 });
  assert.equal(queues.get(getEventQueueName('notifications', 'test-events'))!.jobs.length, 2);
  assert.equal(queues.get(getEventQueueName('notifications', 'test-events'))!.jobs[1].opts?.delay, 2500);

  await assert.rejects(() =>
    publisher.publish({ ...event, eventId: 'not-a-uuid' } as typeof event),
  );

  await publisher.close();
  for (const queue of queues.values()) {
    assert.equal(queue.closed, true);
  }
});

test('RedisEventDeduplicationStore enforces claim, in_progress, duplicate, and release semantics', async () => {
  const client = new FakeRedisClient();
  const store = new RedisEventDeduplicationStore(async () => client);

  assert.equal(await store.claim('notifications', EVT_ID), 'claimed');
  assert.equal(await store.claim('notifications', EVT_ID), 'in_progress');
  assert.equal(await store.claim('location', EVT_ID), 'claimed');

  await store.release('notifications', EVT_ID);
  assert.equal(await store.claim('notifications', EVT_ID), 'claimed');

  await store.complete('notifications', EVT_ID);
  assert.equal(await store.claim('notifications', EVT_ID), 'duplicate');
  assert.equal(await store.claim('location', EVT_ID), 'in_progress');
});

test('BullMqEventConsumer deduplicates completed events, releases on retryable error, and DLQs exhausted/invalid events', async () => {
  const dlq = new FakeQueue();
  const dedup = new InMemoryEventDeduplicationStore();
  let handledCount = 0;

  const consumer = new BullMqEventConsumer({
    consumer: 'notifications',
    connection: { host: '127.0.0.1', port: 6379, maxRetriesPerRequest: null },
    prefix: 'test-events',
    deduplicationStore: dedup,
    dlqQueueFactory: () => dlq,
  });

  consumer.on('user.created', async () => {
    handledCount++;
  });

  const validEvent = createDomainEvent('user.created', { userId: ID_1 }, { eventId: EVT_ID, requestId: REQ_ID });
  await consumer.processJob({ id: EVT_ID, name: 'user.created', data: validEvent, attemptsMade: 0, opts: { attempts: 3 } });
  await consumer.processJob({ id: EVT_ID, name: 'user.created', data: validEvent, attemptsMade: 0, opts: { attempts: 3 } });
  assert.equal(handledCount, 1);
  assert.equal(dlq.jobs.length, 0);

  // Retryable failure releases deduplication lock and does not DLQ before final attempt.
  let flakyAttempts = 0;
  consumer.on('call.started', async () => {
    flakyAttempts++;
    if (flakyAttempts === 1) {
      throw new Error('temporary smtp outage');
    }
  });
  const callEvent = createDomainEvent(
    'call.started',
    { callId: ID_1, groupId: ID_2 },
    { eventId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', requestId: REQ_ID },
  );
  await assert.rejects(
    () => consumer.processJob({ id: callEvent.eventId, name: 'call.started', data: callEvent, attemptsMade: 0, opts: { attempts: 3 } }),
    /temporary smtp outage/,
  );
  assert.equal(dlq.jobs.length, 0);

  await consumer.processJob({ id: callEvent.eventId, name: 'call.started', data: callEvent, attemptsMade: 1, opts: { attempts: 3 } });
  assert.equal(flakyAttempts, 2);
  assert.equal(dlq.jobs.length, 0);

  // Exhausted retries route event to DLQ.
  consumer.on('call.ended', async () => {
    throw new Error('permanent failure');
  });
  const endedEvent = createDomainEvent(
    'call.ended',
    { callId: ID_1, groupId: ID_2 },
    { eventId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', requestId: REQ_ID },
  );
  await assert.rejects(
    () => consumer.processJob({ id: endedEvent.eventId, name: 'call.ended', data: endedEvent, attemptsMade: 2, opts: { attempts: 3 } }),
    /permanent failure/,
  );
  assert.equal(dlq.jobs.length, 1);
  const dlqRecord = dlq.jobs[0].data as DeadLetterRecord;
  assert.equal(dlqRecord.consumer, 'notifications');
  assert.equal(dlqRecord.eventId, endedEvent.eventId);
  assert.equal(dlqRecord.attemptsMade, 3);
  assert.match(dlqRecord.reason, /permanent failure/);

  // Non-retryable error immediately DLQs as UnrecoverableError.
  consumer.on('event.created', async () => {
    throw new NonRetryableEventError('invalid template');
  });
  const createdEvent = createDomainEvent(
    'event.created',
    { eventId: ID_1, groupId: ID_2 },
    { eventId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', requestId: REQ_ID },
  );
  await assert.rejects(
    () => consumer.processJob({ id: createdEvent.eventId, name: 'event.created', data: createdEvent, attemptsMade: 0, opts: { attempts: 5 } }),
    UnrecoverableError,
  );
  assert.equal(dlq.jobs.length, 2);

  // Malformed/poison payload immediately DLQs without hitting handlers.
  await assert.rejects(
    () => consumer.processJob({ id: 'bad-1', name: 'user.created', data: { bad: true }, attemptsMade: 0, opts: { attempts: 5 } }),
    UnrecoverableError,
  );
  assert.equal(dlq.jobs.length, 3);
  assert.equal(consumer.getDeadLetterQueueName(), getDeadLetterQueueName('notifications', 'test-events'));
});

test('InMemoryEventPublisher and sanitizeErrorReason behave safely', async () => {
  const pub = new InMemoryEventPublisher('local-events');
  const event = createDomainEvent('rules.updated', { ruleId: ID_1, versionId: ID_2 });
  const result = await pub.publish(event);
  assert.equal(pub.published.length, 1);
  assert.ok(result.queues.includes(getEventQueueName('gateway', 'local-events')));

  const longReason = sanitizeErrorReason(new Error('x'.repeat(800)));
  assert.ok(longReason.length <= 512);
});
