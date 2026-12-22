import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDomainEvent } from '@circleup/common';
import { NotificationEventsConsumer } from '../src/events/notification-events.consumer';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const GROUP_ID = '22222222-2222-4222-8222-222222222222';

test('NotificationEventsConsumer subscribes to all notification-routed events and dispatches handlers', async () => {
  const consumer = new NotificationEventsConsumer();
  const subscribed = consumer.getSubscribedEvents();

  assert.ok(subscribed.includes('user.created'));
  assert.ok(subscribed.includes('group.member.joined'));
  assert.ok(subscribed.includes('group.member.removed'));
  assert.ok(subscribed.includes('rules.updated'));
  assert.ok(subscribed.includes('call.started'));
  assert.ok(subscribed.includes('call.ended'));
  assert.ok(subscribed.includes('media.upload.completed'));
  assert.ok(subscribed.includes('event.created'));
  assert.ok(subscribed.includes('event.cancelled'));
  assert.ok(subscribed.includes('notification.requested'));
  assert.equal(subscribed.includes('group.deleted'), false);

  const received: string[] = [];
  consumer.registerHandler('user.created', event => {
    received.push(event.payload.userId);
  });

  await consumer.dispatch(createDomainEvent('user.created', { userId: USER_ID }));
  await consumer.dispatch(createDomainEvent('group.member.joined', { groupId: GROUP_ID, userId: USER_ID }));

  assert.deepEqual(received, [USER_ID]);
});

test('NotificationEventsConsumer stays idle when EVENT_BUS_ENABLED is not true', async () => {
  const prev = process.env.EVENT_BUS_ENABLED;
  delete process.env.EVENT_BUS_ENABLED;
  try {
    const consumer = new NotificationEventsConsumer();
    consumer.onModuleInit();
    await consumer.onModuleDestroy();
  } finally {
    if (prev !== undefined) process.env.EVENT_BUS_ENABLED = prev;
  }
});
