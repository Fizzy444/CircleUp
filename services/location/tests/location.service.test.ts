import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Metadata, status } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import { Prisma, PrismaClient } from '../generated/prisma';
import { CoreAuthorizationPort } from '../src/location/core-client.service';
import { LocationEventsPort, LocationRealtimeEventName } from '../src/location/location-events.service';
import { LocationService } from '../src/location/location.service';
import { decodePinCursor, encodePinCursor, extractActorMetadata, SharingStatusProto } from '../src/location/location.types';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const GROUP_ID = '00000000-0000-4000-8000-000000000010';
const SESSION_ID = '00000000-0000-4000-8000-000000000100';
const PIN_ID = '00000000-0000-4000-8000-000000000200';
const REQUEST_ID = '00000000-0000-4000-8000-000000000999';

function actorMetadata(userId = USER_ID, roles = 'USER'): Metadata {
  const metadata = new Metadata();
  metadata.set('x-actor-id', userId);
  metadata.set('x-actor-roles', roles);
  metadata.set('x-request-id', REQUEST_ID);
  return metadata;
}

function futureTimestamp(secondsAhead = 3600) {
  return { seconds: Math.floor((Date.now() + secondsAhead * 1000) / 1000), nanos: 0 };
}

function rpcCode(error: unknown, code: number): boolean {
  return error instanceof RpcException && (error.getError() as { code: number }).code === code;
}

interface PublishedEvent {
  groupId: string;
  event: LocationRealtimeEventName;
  payload: Record<string, unknown>;
  requestId: string;
}

function createFakeEvents(allowUpdate = true) {
  const published: PublishedEvent[] = [];
  const cleared: string[] = [];
  const events: LocationEventsPort = {
    async publishGroupEvent(groupId, event, payload, requestId) {
      published.push({ groupId, event, payload, requestId });
    },
    async acquireUpdateSlot() {
      return allowUpdate;
    },
    async clearThrottle(sessionId) {
      cleared.push(sessionId);
    },
  };
  return { events, published, cleared };
}

function createAllowCore(groupRole = 'MEMBER'): CoreAuthorizationPort {
  return {
    async getMembership() {
      return { membershipId: 'mem-1', groupRole };
    },
    async assertMembership() {
      return { membershipId: 'mem-1', groupRole };
    },
    async assertLocationFeatureEnabled() {},
  };
}

test('extractActorMetadata rejects missing actor identity', () => {
  assert.throws(() => extractActorMetadata(new Metadata()), error => rpcCode(error, status.UNAUTHENTICATED));
});

test('pin cursor round-trips createdAt and id', () => {
  const now = new Date('2026-12-22T03:00:00.000Z');
  const encoded = encodePinCursor({ createdAt: now, id: PIN_ID });
  const decoded = decodePinCursor(encoded);
  assert.equal(decoded?.createdAt.toISOString(), now.toISOString());
  assert.equal(decoded?.id, PIN_ID);
});

test('startSharing creates an active session and publishes location:session.started', async () => {
  const expiresAt = new Date(Date.now() + 3600 * 1000);
  const { events, published } = createFakeEvents();
  const db = {
    locationSharingSession: {
      findFirst: async () => null,
      create: async () => ({ id: SESSION_ID, groupId: GROUP_ID, userId: USER_ID, status: 'ACTIVE', expiresAt }),
    },
  } as unknown as PrismaClient;

  const result = await new LocationService(db, createAllowCore(), events).startSharing(
    { groupId: GROUP_ID, expiresAt: futureTimestamp(3600) },
    actorMetadata(),
  );

  assert.equal(result.sessionId, SESSION_ID);
  assert.equal(result.status, SharingStatusProto.ACTIVE);
  assert.equal(published.length, 1);
  assert.equal(published[0].event, 'location:session.started');
  assert.equal(published[0].groupId, GROUP_ID);
});

test('startSharing rejects duplicate active session with ALREADY_EXISTS', async () => {
  const { events } = createFakeEvents();
  const db = {
    locationSharingSession: {
      findFirst: async () => null,
      create: async () => {
        throw new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: '6.19.0' });
      },
    },
  } as unknown as PrismaClient;

  await assert.rejects(
    new LocationService(db, createAllowCore(), events).startSharing(
      { groupId: GROUP_ID, expiresAt: futureTimestamp(3600) },
      actorMetadata(),
    ),
    error => rpcCode(error, status.ALREADY_EXISTS),
  );
});

test('startSharing rejects disabled location feature and non-members', async () => {
  const { events } = createFakeEvents();
  const db = {} as unknown as PrismaClient;
  const denyCore: CoreAuthorizationPort = {
    async getMembership() {
      throw new RpcException({ code: status.PERMISSION_DENIED, message: 'not a member' });
    },
    async assertMembership() {
      throw new RpcException({ code: status.PERMISSION_DENIED, message: 'not a member' });
    },
    async assertLocationFeatureEnabled() {},
  };

  await assert.rejects(
    new LocationService(db, denyCore, events).startSharing(
      { groupId: GROUP_ID, expiresAt: futureTimestamp(3600) },
      actorMetadata(),
    ),
    error => rpcCode(error, status.PERMISSION_DENIED),
  );
});

test('updateLocation rejects out-of-range coordinates before querying DB', async () => {
  const { events } = createFakeEvents();
  const service = new LocationService({} as PrismaClient, createAllowCore(), events);

  await assert.rejects(
    service.updateLocation({ sessionId: SESSION_ID, latitude: 95, longitude: 0 }, actorMetadata()),
    error => rpcCode(error, status.INVALID_ARGUMENT),
  );
  await assert.rejects(
    service.updateLocation({ sessionId: SESSION_ID, latitude: 0, longitude: -181 }, actorMetadata()),
    error => rpcCode(error, status.INVALID_ARGUMENT),
  );
  await assert.rejects(
    service.updateLocation({ sessionId: SESSION_ID, latitude: Number.NaN, longitude: 0 }, actorMetadata()),
    error => rpcCode(error, status.INVALID_ARGUMENT),
  );
});

test('updateLocation enforces throttling and emits location:updated when allowed', async () => {
  const activeSession = {
    id: SESSION_ID,
    groupId: GROUP_ID,
    userId: USER_ID,
    status: 'ACTIVE',
    expiresAt: new Date(Date.now() + 3600 * 1000),
  };
  const updatedAt = new Date();
  const db = {
    locationSharingSession: { findUnique: async () => activeSession },
    currentLocation: { upsert: async () => ({ updatedAt }) },
  } as unknown as PrismaClient;

  const throttled = createFakeEvents(false);
  await assert.rejects(
    new LocationService(db, createAllowCore(), throttled.events).updateLocation(
      { sessionId: SESSION_ID, latitude: 13.0827, longitude: 80.2707 },
      actorMetadata(),
    ),
    error => rpcCode(error, status.RESOURCE_EXHAUSTED),
  );
  assert.equal(throttled.published.length, 0);

  const allowed = createFakeEvents(true);
  const result = await new LocationService(db, createAllowCore(), allowed.events).updateLocation(
    { sessionId: SESSION_ID, latitude: 13.0827, longitude: 80.2707 },
    actorMetadata(),
  );
  assert.equal(result.stale, false);
  assert.equal(allowed.published.length, 1);
  assert.equal(allowed.published[0].event, 'location:updated');
});

test('stopSharing denies non-owner members but allows group admins and clears throttle', async () => {
  const session = {
    id: SESSION_ID,
    groupId: GROUP_ID,
    userId: OTHER_USER_ID,
    status: 'ACTIVE',
    expiresAt: new Date(Date.now() + 3600 * 1000),
    updatedAt: new Date(),
  };
  const db = {
    locationSharingSession: {
      findUnique: async () => session,
      updateMany: async () => ({ count: 1 }),
    },
  } as unknown as PrismaClient;

  const memberEvents = createFakeEvents();
  await assert.rejects(
    new LocationService(db, createAllowCore('MEMBER'), memberEvents.events).stopSharing(
      { sessionId: SESSION_ID },
      actorMetadata(USER_ID),
    ),
    error => rpcCode(error, status.PERMISSION_DENIED),
  );

  const adminEvents = createFakeEvents();
  const result = await new LocationService(db, createAllowCore('ADMIN'), adminEvents.events).stopSharing(
    { sessionId: SESSION_ID },
    actorMetadata(USER_ID),
  );
  assert.equal(result.status, SharingStatusProto.STOPPED);
  assert.deepEqual(adminEvents.cleared, [SESSION_ID]);
  assert.equal(adminEvents.published[0].event, 'location:session.stopped');
});

test('updateLocation marks expired session as EXPIRED and rejects further writes', async () => {
  const expiredSession = {
    id: SESSION_ID,
    groupId: GROUP_ID,
    userId: USER_ID,
    status: 'ACTIVE',
    expiresAt: new Date(Date.now() - 1000),
  };
  const { events, published, cleared } = createFakeEvents();
  const db = {
    locationSharingSession: {
      findUnique: async () => expiredSession,
      updateMany: async () => ({ count: 1 }),
    },
  } as unknown as PrismaClient;

  await assert.rejects(
    new LocationService(db, createAllowCore(), events).updateLocation(
      { sessionId: SESSION_ID, latitude: 12.97, longitude: 77.59 },
      actorMetadata(),
    ),
    error => rpcCode(error, status.FAILED_PRECONDITION),
  );
  assert.deepEqual(cleared, [SESSION_ID]);
  assert.equal(published[0].event, 'location:session.expired');
});

test('createMapPin validates label and publishes location:pin.created', async () => {
  const createdAt = new Date();
  const expiresAt = new Date(Date.now() + 1800 * 1000);
  const { events, published } = createFakeEvents();
  const db = {
    mapPin: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: PIN_ID,
        groupId: data.groupId,
        creatorId: data.creatorId,
        label: data.label,
        latitude: data.latitude,
        longitude: data.longitude,
        expiresAt,
        createdAt,
      }),
    },
  } as unknown as PrismaClient;

  const service = new LocationService(db, createAllowCore(), events);
  await assert.rejects(
    service.createMapPin({ groupId: GROUP_ID, label: '   ', latitude: 12.97, longitude: 77.59, expiresAt: futureTimestamp(1800) }, actorMetadata()),
    error => rpcCode(error, status.INVALID_ARGUMENT),
  );

  const result = await service.createMapPin(
    { groupId: GROUP_ID, label: 'Meet at gate 2', latitude: 12.97, longitude: 77.59, expiresAt: futureTimestamp(1800) },
    actorMetadata(),
  );
  assert.equal(result.pinId, PIN_ID);
  assert.equal(published[0].event, 'location:pin.created');
  assert.equal(published[0].payload.label, 'Meet at gate 2');
});

test('listVisibleLocations returns active locations and pins with serverTime', async () => {
  const now = new Date();
  const { events } = createFakeEvents();
  const db = {
    $queryRaw: async () => [
      {
        sessionId: SESSION_ID,
        groupId: GROUP_ID,
        userId: OTHER_USER_ID,
        latitude: 13.08,
        longitude: 80.27,
        updatedAt: new Date(now.getTime() - 180_000),
        expiresAt: new Date(now.getTime() + 600_000),
        stale: true,
      },
    ],
    mapPin: {
      findMany: async () => [
        {
          id: PIN_ID,
          groupId: GROUP_ID,
          creatorId: USER_ID,
          label: 'Parking',
          latitude: 13.09,
          longitude: 80.28,
          expiresAt: new Date(now.getTime() + 600_000),
          createdAt: now,
        },
      ],
    },
  } as unknown as PrismaClient;

  const result = await new LocationService(db, createAllowCore(), events).listVisibleLocations(
    { groupId: GROUP_ID, includePins: true },
    actorMetadata(),
  );
  assert.equal(result.locations.length, 1);
  assert.equal(result.locations[0].stale, true);
  assert.equal(result.pins.length, 1);
  assert.equal(result.pins[0].label, 'Parking');
  assert.ok(result.serverTime.seconds > 0);
});

test('deleteMapPin denies unrelated member and allows creator', async () => {
  const pin = { id: PIN_ID, groupId: GROUP_ID, creatorId: OTHER_USER_ID };
  const db = {
    mapPin: {
      findUnique: async () => pin,
      deleteMany: async () => ({ count: 1 }),
    },
  } as unknown as PrismaClient;

  const denied = createFakeEvents();
  await assert.rejects(
    new LocationService(db, createAllowCore('MEMBER'), denied.events).deleteMapPin({ pinId: PIN_ID }, actorMetadata(USER_ID)),
    error => rpcCode(error, status.PERMISSION_DENIED),
  );

  const allowed = createFakeEvents();
  const result = await new LocationService(db, createAllowCore('MEMBER'), allowed.events).deleteMapPin(
    { pinId: PIN_ID },
    actorMetadata(OTHER_USER_ID),
  );
  assert.equal(result.pinId, PIN_ID);
  assert.equal(allowed.published[0].event, 'location:pin.deleted');
});

test('expireStaleRecords expires sessions, deletes expired pins, and publishes events', async () => {
  const { events, published, cleared } = createFakeEvents();
  const db = {
    locationSharingSession: {
      findMany: async () => [{ id: SESSION_ID, groupId: GROUP_ID, userId: USER_ID }],
      updateMany: async () => ({ count: 1 }),
    },
    mapPin: {
      findMany: async () => [{ id: PIN_ID, groupId: GROUP_ID }],
      deleteMany: async () => ({ count: 1 }),
    },
  } as unknown as PrismaClient;

  const result = await new LocationService(db, createAllowCore(), events).expireStaleRecords(new Date(), REQUEST_ID);
  assert.deepEqual(result, { expiredSessions: 1, expiredPins: 1 });
  assert.deepEqual(cleared, [SESSION_ID]);
  assert.deepEqual(
    published.map(item => item.event),
    ['location:session.expired', 'location:pin.expired'],
  );
});

test('handleMembershipRevoked stops active sessions immediately', async () => {
  const { events, published, cleared } = createFakeEvents();
  const db = {
    locationSharingSession: {
      findMany: async () => [{ id: SESSION_ID }],
      updateMany: async () => ({ count: 1 }),
    },
  } as unknown as PrismaClient;

  const stopped = await new LocationService(db, createAllowCore(), events).handleMembershipRevoked(GROUP_ID, USER_ID, REQUEST_ID);
  assert.equal(stopped, 1);
  assert.deepEqual(cleared, [SESSION_ID]);
  assert.equal(published[0].event, 'location:session.stopped');
});
