import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDomainEvent, GrpcAppError, GrpcStatusCode, type ActorContext } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { NotificationEventsConsumer } from '../src/events/notification-events.consumer';
import { NotificationEventsRegistrar } from '../src/notifications/notification-events.registrar';
import { renderNotificationTemplate } from '../src/notifications/notification-templates';
import { NotificationsService } from '../src/notifications/notifications.service';
import type { PushDispatchPort, PushDispatchRequest } from '../src/notifications/push-dispatch.port';
import type { PreferencesService } from '../src/preferences/preferences.service';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const NOTIF_ID = '00000000-0000-4000-8000-000000000100';
const GROUP_ID = '00000000-0000-4000-8000-000000000010';
const REQUEST_ID = '00000000-0000-4000-8000-000000000999';

const actor: ActorContext = { userId: USER_ID, roles: ['USER'], requestId: REQUEST_ID };

function appErrorCode(error: unknown, code: number): boolean {
  return error instanceof GrpcAppError && error.code === code;
}

test('renderNotificationTemplate interpolates placeholders and falls back safely', () => {
  const callNotif = renderNotificationTemplate('call.incoming', { callType: 'VIDEO' });
  assert.equal(callNotif.category, 'calls');
  assert.equal(callNotif.title, 'Incoming group call');
  assert.equal(callNotif.body, 'A VIDEO call is ringing in your group.');

  const unknown = renderNotificationTemplate('custom.event', { message: 'Hello world' });
  assert.equal(unknown.category, 'general');
  assert.equal(unknown.body, 'Hello world');
});

test('enqueueNotification deduplicates, respects preferences, and hands off to push module', async () => {
  const dispatched: PushDispatchRequest[] = [];
  const deliveries: Array<{ status: string }> = [];
  const pushDispatcher: PushDispatchPort = {
    async dispatchPush(req) {
      dispatched.push(req);
      return { dispatched: true, deliveredCount: 1, failedCount: 0, providerMessageIds: ['fcm-1'] };
    },
  };

  let existingRecord: { id: string } | null = null;
  const db = {
    notification: {
      findUnique: async () => existingRecord,
      create: async () => {
        existingRecord = { id: NOTIF_ID };
        return { id: NOTIF_ID };
      },
    },
    notificationDelivery: {
      create: async ({ data }: { data: { status: string } }) => {
        deliveries.push(data);
        return { id: 'del-1' };
      },
    },
  } as unknown as PrismaClient;

  const allowPrefs = {
    async checkPreference() {
      return { allowed: true };
    },
  } as unknown as PreferencesService;

  const service = new NotificationsService(db, pushDispatcher, allowPrefs);

  const first = await service.enqueueNotification(
    { userId: USER_ID, templateKey: 'call.incoming', deduplicationKey: 'call:1:user:1', channel: 'PUSH' },
    actor,
    { payload: { callType: 'AUDIO' } },
  );
  assert.deepEqual(first, { notificationId: NOTIF_ID });
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0].body, 'A AUDIO call is ringing in your group.');
  assert.equal(deliveries[0].status, 'SENT');

  // Duplicate key returns existing notification without double-dispatching
  const second = await service.enqueueNotification(
    { userId: USER_ID, templateKey: 'call.incoming', deduplicationKey: 'call:1:user:1', channel: 'PUSH' },
    actor,
  );
  assert.deepEqual(second, { notificationId: NOTIF_ID });
  assert.equal(dispatched.length, 1);

  // Disabled preference skips push dispatch
  const denyPrefs = { async checkPreference() { return { allowed: false }; } } as unknown as PreferencesService;
  existingRecord = null;
  await new NotificationsService(db, pushDispatcher, denyPrefs).enqueueNotification(
    { userId: USER_ID, templateKey: 'event.created', deduplicationKey: 'evt:1:user:1', channel: 'PUSH' },
    actor,
  );
  assert.equal(dispatched.length, 1);
});

test('listNotifications, markNotificationRead, markAllNotificationsRead, and getUnreadCount work with ownership checks', async () => {
  const now = new Date('2026-12-23T04:00:00.000Z');
  const db = {
    notification: {
      findMany: async () => [
        {
          id: NOTIF_ID,
          userId: USER_ID,
          templateKey: 'user.welcome',
          payload: {},
          deduplicationKey: 'welcome:1',
          readAt: null,
          createdAt: now,
        },
      ],
      count: async () => 1,
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === NOTIF_ID ? { id: NOTIF_ID, userId: USER_ID, readAt: null } : { id: where.id, userId: OTHER_USER_ID, readAt: null },
      update: async () => ({ id: NOTIF_ID }),
      updateMany: async () => ({ count: 3 }),
    },
  } as unknown as PrismaClient;

  const service = new NotificationsService(db, {
    async dispatchPush() {
      return { dispatched: false, deliveredCount: 0, failedCount: 0, providerMessageIds: [] };
    },
  });

  const inbox = await service.listNotifications({ page: { limit: 10 } }, actor);
  assert.equal(inbox.unreadCount, 1);
  assert.equal(inbox.items[0].title, 'Welcome to CircleUp');
  assert.equal(inbox.items[0].read, false);

  await assert.rejects(
    service.markNotificationRead({ notificationId: '00000000-0000-4000-8000-000000000199' }, actor),
    error => appErrorCode(error, GrpcStatusCode.PERMISSION_DENIED),
  );

  const marked = await service.markNotificationRead({ notificationId: NOTIF_ID }, actor);
  assert.equal(marked.notificationId, NOTIF_ID);
  assert.ok(marked.readAt.seconds > 0);

  assert.deepEqual(await service.markAllNotificationsRead(actor), { updatedCount: 3 });
  assert.deepEqual(await service.getUnreadCount(actor), { unreadCount: 1 });
});

test('NotificationEventsRegistrar dispatches domain events into NotificationsService', async () => {
  const enqueued: Array<Record<string, unknown>> = [];
  const fakeService = {
    async enqueueNotification(input: Record<string, unknown>) {
      enqueued.push(input);
      return { notificationId: NOTIF_ID };
    },
  } as unknown as NotificationsService;

  const consumer = new NotificationEventsConsumer();
  new NotificationEventsRegistrar(consumer, fakeService).onModuleInit();

  await consumer.dispatch(createDomainEvent('user.created', { userId: USER_ID }, { requestId: REQUEST_ID }));
  await consumer.dispatch(createDomainEvent('group.member.joined', { groupId: GROUP_ID, userId: USER_ID }, { requestId: REQUEST_ID }));
  await consumer.dispatch(
    createDomainEvent(
      'notification.requested',
      { userId: USER_ID, templateKey: 'event.created', deduplicationKey: 'evt-99' },
      { requestId: REQUEST_ID },
    ),
  );

  assert.equal(enqueued.length, 3);
  assert.deepEqual(
    enqueued.map(e => e.templateKey),
    ['user.welcome', 'group.member.joined', 'event.created'],
  );
});
