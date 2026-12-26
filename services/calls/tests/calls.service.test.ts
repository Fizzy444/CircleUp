import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Metadata, status } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import { PrismaClient } from '../generated/prisma';
import { CallsEventsPort, CallRealtimeEventName } from '../src/calls/calls-events.service';
import { CallsService } from '../src/calls/calls.service';
import { CallStatusProto, CallTypeProto, decodeCallCursor, encodeCallCursor } from '../src/calls/calls.types';
import { CoreCallsPort } from '../src/calls/core-client.service';
import { LiveKitPort, VerifiedWebhookEvent } from '../src/calls/livekit.service';
import { NotificationsCallsPort } from '../src/calls/notifications-client.service';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const GROUP_ID = '00000000-0000-4000-8000-000000000010';
const EVENT_ID = '00000000-0000-4000-8000-000000000020';
const CALL_ID = '00000000-0000-4000-8000-000000000100';
const PARTICIPANT_ID = '00000000-0000-4000-8000-000000000200';
const REQUEST_ID = '00000000-0000-4000-8000-000000000999';

function actorMetadata(userId = USER_ID, roles = 'USER'): Metadata {
  const metadata = new Metadata();
  metadata.set('x-actor-id', userId);
  metadata.set('x-actor-roles', roles);
  metadata.set('x-request-id', REQUEST_ID);
  return metadata;
}

function rpcCode(error: unknown, code: number): boolean {
  return error instanceof RpcException && (error.getError() as { code: number }).code === code;
}

interface PublishedEvent {
  scope: 'group' | 'user';
  targetId: string;
  event: CallRealtimeEventName;
  payload: Record<string, unknown>;
}

function createFakeEvents() {
  const published: PublishedEvent[] = [];
  const events: CallsEventsPort = {
    async publishGroupEvent(groupId, event, payload) {
      published.push({ scope: 'group', targetId: groupId, event, payload });
    },
    async publishUserEvent(userId, event, payload) {
      published.push({ scope: 'user', targetId: userId, event, payload });
    },
  };
  return { events, published };
}

function createFakeCore(overrides: Partial<CoreCallsPort> = {}): CoreCallsPort {
  return {
    async assertMembership() {
      return { membershipId: 'mem-1', groupRole: 'MEMBER' };
    },
    async assertCallsFeatureEnabled() {},
    async getCallLimits() {
      return { maxParticipants: 8, maxDurationSeconds: 3600 };
    },
    ...overrides,
  };
}

function createFakeLiveKit(webhookResult?: VerifiedWebhookEvent) {
  const createdRooms: Array<{ roomName: string; maxParticipants: number }> = [];
  const removedParticipants: Array<{ roomName: string; userId: string }> = [];
  const deletedRooms: string[] = [];
  const livekit: LiveKitPort = {
    async createRoom(roomName, maxParticipants) {
      createdRooms.push({ roomName, maxParticipants });
    },
    async issueJoinToken({ roomName }) {
      return {
        serverUrl: 'ws://localhost:7880',
        roomName,
        accessToken: 'fake-short-lived-jwt',
        expiresAt: new Date(Date.now() + 300_000),
      };
    },
    async removeParticipant(roomName, userId) {
      removedParticipants.push({ roomName, userId });
    },
    async deleteRoom(roomName) {
      deletedRooms.push(roomName);
    },
    async verifyWebhook() {
      if (!webhookResult) {
        throw new RpcException({ code: status.UNAUTHENTICATED, message: 'invalid signature' });
      }
      return webhookResult;
    },
  };
  return { livekit, createdRooms, removedParticipants, deletedRooms };
}

function createFakeNotifications() {
  const sent: Array<{ recipientUserId: string; callId: string }> = [];
  const notifications: NotificationsCallsPort = {
    async notifyIncomingCall(recipientUserId, callId) {
      sent.push({ recipientUserId, callId });
    },
  };
  return { notifications, sent };
}

test('call cursor round-trips createdAt and id', () => {
  const now = new Date('2026-12-22T06:00:00.000Z');
  const decoded = decodeCallCursor(encodeCallCursor({ createdAt: now, id: CALL_ID }));
  assert.equal(decoded?.createdAt.toISOString(), now.toISOString());
  assert.equal(decoded?.id, CALL_ID);
});

test('startCall creates PENDING call, creates LiveKit room, and publishes call:incoming', async () => {
  const { events, published } = createFakeEvents();
  const { livekit, createdRooms } = createFakeLiveKit();
  const { notifications } = createFakeNotifications();
  const now = new Date();
  const db = {
    call: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        status: 'PENDING',
        createdAt: now,
        endedAt: null,
      }),
    },
  } as unknown as PrismaClient;

  const result = await new CallsService(db, createFakeCore(), livekit, notifications, events).startCall(
    { groupId: GROUP_ID, eventId: EVENT_ID, type: CallTypeProto.VIDEO },
    actorMetadata(),
  );

  assert.equal(result.status, CallStatusProto.PENDING);
  assert.equal(result.maxParticipants, 8);
  assert.equal(result.maxDurationSeconds, 3600);
  assert.equal(createdRooms.length, 1);
  assert.equal(published[0].event, 'call:incoming');
  assert.equal(published[0].payload.eventId, EVENT_ID);
});

test('startCall rejects invalid call type and unauthenticated caller', async () => {
  const { events } = createFakeEvents();
  const { livekit } = createFakeLiveKit();
  const { notifications } = createFakeNotifications();
  const service = new CallsService({} as PrismaClient, createFakeCore(), livekit, notifications, events);

  await assert.rejects(
    service.startCall({ groupId: GROUP_ID, type: CallTypeProto.UNSPECIFIED }, actorMetadata()),
    error => rpcCode(error, status.INVALID_ARGUMENT),
  );
  await assert.rejects(
    service.startCall({ groupId: GROUP_ID, type: CallTypeProto.AUDIO }, new Metadata()),
    error => rpcCode(error, status.UNAUTHENTICATED),
  );
});

test('joinCall enforces participant cap with RESOURCE_EXHAUSTED', async () => {
  const { events } = createFakeEvents();
  const { livekit } = createFakeLiveKit();
  const { notifications } = createFakeNotifications();
  const db = {
    call: {
      findUnique: async () => ({
        id: CALL_ID,
        groupId: GROUP_ID,
        roomId: 'room-1',
        type: 'AUDIO',
        status: 'ACTIVE',
        createdAt: new Date(),
      }),
    },
    callParticipant: {
      findFirst: async () => null,
      count: async () => 2,
    },
  } as unknown as PrismaClient;

  await assert.rejects(
    new CallsService(
      db,
      createFakeCore({ getCallLimits: async () => ({ maxParticipants: 2, maxDurationSeconds: 3600 }) }),
      livekit,
      notifications,
      events,
    ).joinCall({ callId: CALL_ID }, actorMetadata()),
    error => rpcCode(error, status.RESOURCE_EXHAUSTED),
  );
});

test('joinCall transitions PENDING to ACTIVE, issues LiveKit token, and emits joined event', async () => {
  const { events, published } = createFakeEvents();
  const { livekit } = createFakeLiveKit();
  const { notifications } = createFakeNotifications();
  const now = new Date();
  let updatedStatus = 'PENDING';
  const db = {
    call: {
      findUnique: async () => ({
        id: CALL_ID,
        groupId: GROUP_ID,
        roomId: 'room-1',
        type: 'VIDEO',
        status: 'PENDING',
        createdAt: now,
      }),
      updateMany: async ({ data }: { data: { status: string } }) => {
        updatedStatus = data.status;
        return { count: 1 };
      },
    },
    callParticipant: {
      findFirst: async () => null,
      count: async () => 0,
      create: async () => ({ id: PARTICIPANT_ID, callId: CALL_ID, userId: USER_ID, joinedAt: now, leftAt: null }),
    },
  } as unknown as PrismaClient;

  const result = await new CallsService(db, createFakeCore(), livekit, notifications, events).joinCall(
    { callId: CALL_ID },
    actorMetadata(),
  );

  assert.equal(updatedStatus, 'ACTIVE');
  assert.equal(result.participantId, PARTICIPANT_ID);
  assert.equal(result.livekit.accessToken, 'fake-short-lived-jwt');
  assert.equal(result.status, CallStatusProto.ACTIVE);
  assert.equal(published[0].event, 'call:participant.joined');
});

test('leaveCall marks participant left and removes from LiveKit', async () => {
  const { events, published } = createFakeEvents();
  const { livekit, removedParticipants } = createFakeLiveKit();
  const { notifications } = createFakeNotifications();
  const db = {
    call: { findUnique: async () => ({ id: CALL_ID, groupId: GROUP_ID, roomId: 'room-1' }) },
    callParticipant: {
      findFirst: async () => ({ id: PARTICIPANT_ID, callId: CALL_ID, userId: USER_ID, leftAt: null }),
      updateMany: async () => ({ count: 1 }),
      count: async () => 1,
    },
  } as unknown as PrismaClient;

  const result = await new CallsService(db, createFakeCore(), livekit, notifications, events).leaveCall(
    { callId: CALL_ID },
    actorMetadata(),
  );
  assert.equal(result.participantId, PARTICIPANT_ID);
  assert.deepEqual(removedParticipants, [{ roomName: 'room-1', userId: USER_ID }]);
  assert.equal(published[0].event, 'call:participant.left');
});

test('endCall denies non-host member and allows host with room deletion', async () => {
  const call = {
    id: CALL_ID,
    groupId: GROUP_ID,
    createdById: OTHER_USER_ID,
    roomId: 'room-1',
    status: 'ACTIVE',
    endedAt: null,
    updatedAt: new Date(),
  };
  const db = {
    call: {
      findUnique: async () => call,
      updateMany: async () => ({ count: 1 }),
    },
    callParticipant: { updateMany: async () => ({ count: 2 }) },
  } as unknown as PrismaClient;

  const denied = createFakeEvents();
  const deniedLk = createFakeLiveKit();
  await assert.rejects(
    new CallsService(db, createFakeCore(), deniedLk.livekit, createFakeNotifications().notifications, denied.events).endCall(
      { callId: CALL_ID },
      actorMetadata(USER_ID),
    ),
    error => rpcCode(error, status.PERMISSION_DENIED),
  );

  const allowed = createFakeEvents();
  const allowedLk = createFakeLiveKit();
  const result = await new CallsService(
    db,
    createFakeCore(),
    allowedLk.livekit,
    createFakeNotifications().notifications,
    allowed.events,
  ).endCall({ callId: CALL_ID }, actorMetadata(OTHER_USER_ID));
  assert.equal(result.status, CallStatusProto.ENDED);
  assert.deepEqual(allowedLk.deletedRooms, ['room-1']);
  assert.equal(allowed.published[0].event, 'call:ended');
});

test('processLiveKitWebhook rejects invalid signature and ends call on room_finished', async () => {
  const db = {
    call: {
      findUnique: async () => ({ id: CALL_ID, groupId: GROUP_ID, roomId: 'room-1', status: 'ACTIVE', eventId: null }),
      updateMany: async () => ({ count: 1 }),
    },
    callParticipant: { updateMany: async () => ({ count: 1 }) },
  } as unknown as PrismaClient;

  await assert.rejects(
    new CallsService(
      db,
      createFakeCore(),
      createFakeLiveKit(undefined).livekit,
      createFakeNotifications().notifications,
      createFakeEvents().events,
    ).processLiveKitWebhook({ rawBody: Buffer.from('{}'), authorizationHeader: 'bad' }),
    error => rpcCode(error, status.UNAUTHENTICATED),
  );

  const okEvents = createFakeEvents();
  const okLk = createFakeLiveKit({ event: 'room_finished', roomName: 'room-1' });
  const result = await new CallsService(
    db,
    createFakeCore(),
    okLk.livekit,
    createFakeNotifications().notifications,
    okEvents.events,
  ).processLiveKitWebhook({ rawBody: Buffer.from('{"event":"room_finished"}'), authorizationHeader: 'valid' });
  assert.deepEqual(result, { handled: true, eventType: 'room_finished' });
  assert.equal(okEvents.published[0].event, 'call:ended');
  // room_finished should not redundantly delete the already-finished LiveKit room.
  assert.deepEqual(okLk.deletedRooms, []);
});

test('enforceLifecycleLimits cancels timed-out pending calls and ends over-duration calls', async () => {
  const { events, published } = createFakeEvents();
  const { livekit, deletedRooms } = createFakeLiveKit();
  const db = {
    call: {
      findMany: async ({ where }: { where: { status: string } }) =>
        where.status === 'PENDING'
          ? [{ id: CALL_ID, groupId: GROUP_ID, roomId: 'pending-room', eventId: null }]
          : [{ id: EVENT_ID, groupId: GROUP_ID, roomId: 'active-room', eventId: EVENT_ID }],
      updateMany: async () => ({ count: 1 }),
    },
    callParticipant: { updateMany: async () => ({ count: 0 }) },
  } as unknown as PrismaClient;

  const result = await new CallsService(
    db,
    createFakeCore(),
    livekit,
    createFakeNotifications().notifications,
    events,
  ).enforceLifecycleLimits(new Date(), REQUEST_ID);

  assert.deepEqual(result, { cancelledPending: 1, endedExpired: 1 });
  assert.deepEqual(deletedRooms, ['pending-room', 'active-room']);
  assert.deepEqual(
    published.map(p => p.event),
    ['call:cancelled', 'call:ended'],
  );
});

test('ringUsers dispatches user events and push notifications skipping the caller', async () => {
  const { events, published } = createFakeEvents();
  const { notifications, sent } = createFakeNotifications();
  const db = {
    call: {
      findUnique: async () => ({
        id: CALL_ID,
        groupId: GROUP_ID,
        eventId: null,
        createdById: USER_ID,
        type: 'AUDIO',
        status: 'PENDING',
        createdAt: new Date(),
      }),
    },
  } as unknown as PrismaClient;

  const count = await new CallsService(db, createFakeCore(), createFakeLiveKit().livekit, notifications, events).ringUsers(
    CALL_ID,
    [USER_ID, OTHER_USER_ID],
    actorMetadata(USER_ID),
  );
  assert.equal(count, 1);
  assert.deepEqual(sent, [{ recipientUserId: OTHER_USER_ID, callId: CALL_ID }]);
  assert.equal(published[0].scope, 'user');
  assert.equal(published[0].targetId, OTHER_USER_ID);
});
