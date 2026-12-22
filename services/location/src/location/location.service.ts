import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Metadata, status } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '../../generated/prisma';
import { maxPinDurationSeconds, maxSharingDurationSeconds, staleAfterSeconds } from '../config';
import { CoreAuthorizationPort, CoreClientService } from './core-client.service';
import { LocationEventsPort, LocationEventsService } from './location-events.service';
import {
  decodePinCursor,
  encodePinCursor,
  extractActorMetadata,
  notFound,
  parseCoordinates,
  parseFutureExpiry,
  parsePageLimit,
  parsePinLabel,
  parseUuid,
  permissionDenied,
  toProtoStatus,
  toProtoTimestamp,
} from './location.types';

interface VisibleLocationRow {
  sessionId: string;
  groupId: string;
  userId: string;
  latitude: number;
  longitude: number;
  updatedAt: Date;
  expiresAt: Date;
  stale: boolean;
}

export interface ExpirySweepResult {
  expiredSessions: number;
  expiredPins: number;
}

const ADMIN_GROUP_ROLES = new Set(['OWNER', 'ADMIN']);

@Injectable()
export class LocationService implements OnModuleDestroy {
  private readonly logger = new Logger(LocationService.name);

  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(CoreClientService) private readonly core: CoreAuthorizationPort,
    @Inject(LocationEventsService) private readonly events: LocationEventsPort,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  async startSharing(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = extractActorMetadata(metadata);
    const groupId = parseUuid(input.groupId, 'groupId');
    const now = new Date();
    const expiresAt = parseFutureExpiry(input.expiresAt, 'expiresAt', maxSharingDurationSeconds, now);

    await this.core.assertMembership(groupId, actor);
    await this.core.assertLocationFeatureEnabled(actor);

    // Expire any stale active session for this user/group before opening a new one.
    const existing = await this.db.locationSharingSession.findFirst({
      where: { groupId, userId: actor.userId, status: 'ACTIVE' },
    });
    if (existing) {
      if (existing.expiresAt <= now) {
        const updated = await this.db.locationSharingSession.updateMany({
          where: { id: existing.id, status: 'ACTIVE' },
          data: { status: 'EXPIRED' },
        });
        if (updated.count === 1) {
          await this.events.clearThrottle(existing.id);
          await this.events.publishGroupEvent(
            groupId,
            'location:session.expired',
            { sessionId: existing.id, groupId, userId: actor.userId, status: 'EXPIRED', expiredAt: now.toISOString() },
            actor.requestId,
          );
        }
      } else {
        throw new RpcException({
          code: status.ALREADY_EXISTS,
          message: 'An active location sharing session already exists for this group.',
        });
      }
    }

    let session;
    try {
      session = await this.db.locationSharingSession.create({
        data: { groupId, userId: actor.userId, expiresAt, status: 'ACTIVE' },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new RpcException({
          code: status.ALREADY_EXISTS,
          message: 'An active location sharing session already exists for this group.',
        });
      }
      throw error;
    }

    await this.events.publishGroupEvent(
      groupId,
      'location:session.started',
      { sessionId: session.id, groupId, userId: actor.userId, status: 'ACTIVE', expiresAt: session.expiresAt.toISOString() },
      actor.requestId,
    );

    this.logger.log(JSON.stringify({ msg: 'sharing_started', sessionId: session.id, groupId, requestId: actor.requestId }));
    return {
      sessionId: session.id,
      expiresAt: toProtoTimestamp(session.expiresAt),
      status: toProtoStatus(session.status),
    };
  }

  async stopSharing(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = extractActorMetadata(metadata);
    const sessionId = parseUuid(input.sessionId, 'sessionId');
    const now = new Date();

    const session = await this.db.locationSharingSession.findUnique({ where: { id: sessionId } });
    if (!session) notFound('Location sharing session not found.');

    if (session.userId !== actor.userId) {
      const membership = await this.core.assertMembership(session.groupId, actor);
      if (!ADMIN_GROUP_ROLES.has(membership.groupRole)) {
        permissionDenied('Only the session owner or a group admin can stop this sharing session.');
      }
    }

    if (session.status !== 'ACTIVE') {
      return {
        sessionId: session.id,
        status: toProtoStatus(session.status),
        stoppedAt: toProtoTimestamp(session.updatedAt),
      };
    }

    const nextStatus = session.expiresAt <= now ? 'EXPIRED' : 'STOPPED';
    const updated = await this.db.locationSharingSession.updateMany({
      where: { id: session.id, status: 'ACTIVE' },
      data: { status: nextStatus },
    });

    await this.events.clearThrottle(session.id);

    if (updated.count === 1) {
      if (nextStatus === 'EXPIRED') {
        await this.events.publishGroupEvent(
          session.groupId,
          'location:session.expired',
          { sessionId: session.id, groupId: session.groupId, userId: session.userId, status: 'EXPIRED', expiredAt: now.toISOString() },
          actor.requestId,
        );
      } else {
        await this.events.publishGroupEvent(
          session.groupId,
          'location:session.stopped',
          { sessionId: session.id, groupId: session.groupId, userId: session.userId, status: 'STOPPED', stoppedAt: now.toISOString() },
          actor.requestId,
        );
      }
      this.logger.log(JSON.stringify({ msg: 'sharing_ended', sessionId: session.id, groupId: session.groupId, status: nextStatus, requestId: actor.requestId }));
    }

    return {
      sessionId: session.id,
      status: toProtoStatus(nextStatus),
      stoppedAt: toProtoTimestamp(now),
    };
  }

  async updateLocation(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = extractActorMetadata(metadata);
    const sessionId = parseUuid(input.sessionId, 'sessionId');
    const { latitude, longitude } = parseCoordinates(input.latitude, input.longitude);
    const now = new Date();

    const session = await this.db.locationSharingSession.findUnique({ where: { id: sessionId } });
    if (!session) notFound('Location sharing session not found.');
    if (session.userId !== actor.userId) {
      permissionDenied('You can only update your own location sharing session.');
    }
    if (session.status !== 'ACTIVE') {
      throw new RpcException({ code: status.FAILED_PRECONDITION, message: 'Location sharing session is no longer active.' });
    }
    if (session.expiresAt <= now) {
      const updated = await this.db.locationSharingSession.updateMany({
        where: { id: session.id, status: 'ACTIVE' },
        data: { status: 'EXPIRED' },
      });
      await this.events.clearThrottle(session.id);
      if (updated.count === 1) {
        await this.events.publishGroupEvent(
          session.groupId,
          'location:session.expired',
          { sessionId: session.id, groupId: session.groupId, userId: session.userId, status: 'EXPIRED', expiredAt: now.toISOString() },
          actor.requestId,
        );
      }
      throw new RpcException({ code: status.FAILED_PRECONDITION, message: 'Location sharing session has expired.' });
    }

    await this.core.assertMembership(session.groupId, actor);
    await this.core.assertLocationFeatureEnabled(actor);

    const allowed = await this.events.acquireUpdateSlot(session.id);
    if (!allowed) {
      throw new RpcException({
        code: status.RESOURCE_EXHAUSTED,
        message: 'Location updates are being sent too frequently.',
      });
    }

    // Never write the generated PostGIS `position` column directly.
    const current = await this.db.currentLocation.upsert({
      where: { sessionId: session.id },
      create: { sessionId: session.id, latitude, longitude },
      update: { latitude, longitude },
      select: { updatedAt: true },
    });

    await this.events.publishGroupEvent(
      session.groupId,
      'location:updated',
      {
        sessionId: session.id,
        groupId: session.groupId,
        userId: session.userId,
        latitude,
        longitude,
        updatedAt: current.updatedAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        stale: false,
      },
      actor.requestId,
    );

    return {
      updatedAt: toProtoTimestamp(current.updatedAt),
      stale: false,
    };
  }

  async createMapPin(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = extractActorMetadata(metadata);
    const groupId = parseUuid(input.groupId, 'groupId');
    const label = parsePinLabel(input.label);
    const { latitude, longitude } = parseCoordinates(input.latitude, input.longitude);
    const now = new Date();
    const expiresAt = parseFutureExpiry(input.expiresAt, 'expiresAt', maxPinDurationSeconds, now);

    await this.core.assertMembership(groupId, actor);
    await this.core.assertLocationFeatureEnabled(actor);

    // Never write the generated PostGIS `position` column directly.
    const pin = await this.db.mapPin.create({
      data: { groupId, creatorId: actor.userId, label, latitude, longitude, expiresAt },
    });

    await this.events.publishGroupEvent(
      groupId,
      'location:pin.created',
      {
        pinId: pin.id,
        groupId: pin.groupId,
        creatorId: pin.creatorId,
        label: pin.label,
        latitude: pin.latitude,
        longitude: pin.longitude,
        expiresAt: pin.expiresAt.toISOString(),
        createdAt: pin.createdAt.toISOString(),
      },
      actor.requestId,
    );

    this.logger.log(JSON.stringify({ msg: 'map_pin_created', pinId: pin.id, groupId, requestId: actor.requestId }));
    return {
      pinId: pin.id,
      expiresAt: toProtoTimestamp(pin.expiresAt),
      createdAt: toProtoTimestamp(pin.createdAt),
    };
  }

  async listVisibleLocations(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = extractActorMetadata(metadata);
    const groupId = parseUuid(input.groupId, 'groupId');
    const includePins = input.includePins !== false;
    const now = new Date();

    await this.core.assertMembership(groupId, actor);
    await this.core.assertLocationFeatureEnabled(actor);

    const rows = await this.db.$queryRaw<VisibleLocationRow[]>(
      Prisma.sql`
        SELECT
          s."id" AS "sessionId",
          s."groupId" AS "groupId",
          s."userId" AS "userId",
          c."latitude" AS "latitude",
          c."longitude" AS "longitude",
          c."updatedAt" AS "updatedAt",
          s."expiresAt" AS "expiresAt",
          (c."updatedAt" < (${now}::timestamptz - make_interval(secs => ${staleAfterSeconds}::double precision))) AS "stale"
        FROM "LocationSharingSession" s
        INNER JOIN "CurrentLocation" c ON c."sessionId" = s."id"
        WHERE s."groupId" = ${groupId}::uuid
          AND s."status" = 'ACTIVE'
          AND s."expiresAt" > ${now}::timestamptz
        ORDER BY c."updatedAt" DESC
      `,
    );

    const pins = includePins
      ? await this.db.mapPin.findMany({
          where: { groupId, expiresAt: { gt: now } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
      : [];

    return {
      locations: rows.map(row => ({
        sessionId: row.sessionId,
        groupId: row.groupId,
        userId: row.userId,
        latitude: row.latitude,
        longitude: row.longitude,
        updatedAt: toProtoTimestamp(new Date(row.updatedAt)),
        expiresAt: toProtoTimestamp(new Date(row.expiresAt)),
        stale: Boolean(row.stale),
      })),
      pins: pins.map(pin => ({
        pinId: pin.id,
        groupId: pin.groupId,
        creatorId: pin.creatorId,
        label: pin.label,
        latitude: pin.latitude,
        longitude: pin.longitude,
        expiresAt: toProtoTimestamp(pin.expiresAt),
        createdAt: toProtoTimestamp(pin.createdAt),
      })),
      serverTime: toProtoTimestamp(now),
    };
  }

  async getActiveSharingSession(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = extractActorMetadata(metadata);
    const groupId = parseUuid(input.groupId, 'groupId');
    const now = new Date();

    await this.core.assertMembership(groupId, actor);

    const session = await this.db.locationSharingSession.findFirst({
      where: { groupId, userId: actor.userId, status: 'ACTIVE', expiresAt: { gt: now } },
    });

    if (!session) return {};

    return {
      session: {
        sessionId: session.id,
        groupId: session.groupId,
        userId: session.userId,
        status: toProtoStatus(session.status),
        expiresAt: toProtoTimestamp(session.expiresAt),
        createdAt: toProtoTimestamp(session.createdAt),
        updatedAt: toProtoTimestamp(session.updatedAt),
      },
    };
  }

  async listMapPins(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = extractActorMetadata(metadata);
    const groupId = parseUuid(input.groupId, 'groupId');
    const page = (input.page && typeof input.page === 'object' ? input.page : {}) as { limit?: unknown; cursor?: unknown };
    const limit = parsePageLimit(page.limit);
    const cursor = decodePinCursor(page.cursor);
    const now = new Date();

    await this.core.assertMembership(groupId, actor);

    const where: Prisma.MapPinWhereInput = {
      groupId,
      expiresAt: { gt: now },
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await this.db.mapPin.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];

    return {
      pins: items.map(pin => ({
        pinId: pin.id,
        groupId: pin.groupId,
        creatorId: pin.creatorId,
        label: pin.label,
        latitude: pin.latitude,
        longitude: pin.longitude,
        expiresAt: toProtoTimestamp(pin.expiresAt),
        createdAt: toProtoTimestamp(pin.createdAt),
      })),
      page: {
        nextCursor: hasMore && last ? encodePinCursor({ createdAt: last.createdAt, id: last.id }) : '',
      },
    };
  }

  async deleteMapPin(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = extractActorMetadata(metadata);
    const pinId = parseUuid(input.pinId, 'pinId');
    const now = new Date();

    const pin = await this.db.mapPin.findUnique({ where: { id: pinId } });
    if (!pin) notFound('Map pin not found.');

    if (pin.creatorId !== actor.userId) {
      const membership = await this.core.assertMembership(pin.groupId, actor);
      if (!ADMIN_GROUP_ROLES.has(membership.groupRole)) {
        permissionDenied('Only the pin creator or a group admin can delete this pin.');
      }
    }

    const deleted = await this.db.mapPin.deleteMany({ where: { id: pin.id } });
    if (deleted.count === 1) {
      await this.events.publishGroupEvent(
        pin.groupId,
        'location:pin.deleted',
        { pinId: pin.id, groupId: pin.groupId, deletedAt: now.toISOString() },
        actor.requestId,
      );
      this.logger.log(JSON.stringify({ msg: 'map_pin_deleted', pinId: pin.id, groupId: pin.groupId, requestId: actor.requestId }));
    }

    return { pinId: pin.id };
  }

  async expireStaleRecords(now = new Date(), requestId = randomUUID()): Promise<ExpirySweepResult> {
    const expiredSessionsList = await this.db.locationSharingSession.findMany({
      where: { status: 'ACTIVE', expiresAt: { lte: now } },
      select: { id: true, groupId: true, userId: true },
      take: 200,
    });

    let expiredSessions = 0;
    for (const session of expiredSessionsList) {
      const result = await this.db.locationSharingSession.updateMany({
        where: { id: session.id, status: 'ACTIVE' },
        data: { status: 'EXPIRED' },
      });
      if (result.count === 1) {
        expiredSessions++;
        await this.events.clearThrottle(session.id);
        await this.events.publishGroupEvent(
          session.groupId,
          'location:session.expired',
          { sessionId: session.id, groupId: session.groupId, userId: session.userId, status: 'EXPIRED', expiredAt: now.toISOString() },
          requestId,
        );
      }
    }

    const expiredPinsList = await this.db.mapPin.findMany({
      where: { expiresAt: { lte: now } },
      select: { id: true, groupId: true },
      take: 200,
    });

    let expiredPins = 0;
    for (const pin of expiredPinsList) {
      const result = await this.db.mapPin.deleteMany({ where: { id: pin.id } });
      if (result.count === 1) {
        expiredPins++;
        await this.events.publishGroupEvent(
          pin.groupId,
          'location:pin.expired',
          { pinId: pin.id, groupId: pin.groupId, expiredAt: now.toISOString() },
          requestId,
        );
      }
    }

    return { expiredSessions, expiredPins };
  }

  async handleMembershipRevoked(groupId: string, userId: string, requestId = randomUUID()): Promise<number> {
    const now = new Date();
    const active = await this.db.locationSharingSession.findMany({
      where: { groupId, userId, status: 'ACTIVE' },
      select: { id: true },
    });

    let stopped = 0;
    for (const session of active) {
      const result = await this.db.locationSharingSession.updateMany({
        where: { id: session.id, status: 'ACTIVE' },
        data: { status: 'STOPPED' },
      });
      if (result.count === 1) {
        stopped++;
        await this.events.clearThrottle(session.id);
        await this.events.publishGroupEvent(
          groupId,
          'location:session.stopped',
          { sessionId: session.id, groupId, userId, status: 'STOPPED', stoppedAt: now.toISOString() },
          requestId,
        );
      }
    }
    return stopped;
  }

  async handleGroupDeleted(groupId: string, requestId = randomUUID()): Promise<{ stoppedSessions: number; deletedPins: number }> {
    const now = new Date();
    const active = await this.db.locationSharingSession.findMany({
      where: { groupId, status: 'ACTIVE' },
      select: { id: true, userId: true },
    });

    let stoppedSessions = 0;
    for (const session of active) {
      const result = await this.db.locationSharingSession.updateMany({
        where: { id: session.id, status: 'ACTIVE' },
        data: { status: 'STOPPED' },
      });
      if (result.count === 1) {
        stoppedSessions++;
        await this.events.clearThrottle(session.id);
        await this.events.publishGroupEvent(
          groupId,
          'location:session.stopped',
          { sessionId: session.id, groupId, userId: session.userId, status: 'STOPPED', stoppedAt: now.toISOString() },
          requestId,
        );
      }
    }

    const pins = await this.db.mapPin.findMany({ where: { groupId }, select: { id: true } });
    let deletedPins = 0;
    for (const pin of pins) {
      const result = await this.db.mapPin.deleteMany({ where: { id: pin.id } });
      if (result.count === 1) {
        deletedPins++;
        await this.events.publishGroupEvent(
          groupId,
          'location:pin.deleted',
          { pinId: pin.id, groupId, deletedAt: now.toISOString() },
          requestId,
        );
      }
    }

    return { stoppedSessions, deletedPins };
  }
}
