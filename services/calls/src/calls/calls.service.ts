import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Metadata } from '@grpc/grpc-js';
import { randomUUID } from 'node:crypto';
import { GrpcAppError, isUuid } from '@circleup/common';
import { Prisma, PrismaClient } from '../../generated/prisma';
import { defaultMaxDurationSeconds, defaultMaxParticipants, ringTimeoutSeconds } from '../config';
import { CallsEventsPort, CallsEventsService } from './calls-events.service';
import {
  buildRoomId,
  decodeCallCursor,
  encodeCallCursor,
  extractRawBody,
  fromProtoCallStatus,
  fromProtoCallType,
  parseOptionalUuid,
  parsePageLimit,
  parseUuid,
  requireActor,
  throwRpc,
  toProtoCallStatus,
  toProtoCallType,
  toProtoTimestamp,
} from './calls.types';
import { CoreCallsPort, CoreClientService } from './core-client.service';
import { LiveKitPort, LiveKitService } from './livekit.service';
import { NotificationsCallsPort, NotificationsClientService } from './notifications-client.service';

const ADMIN_GROUP_ROLES = new Set(['OWNER', 'ADMIN']);

export interface LifecycleSweepResult {
  cancelledPending: number;
  endedExpired: number;
}

@Injectable()
export class CallsService implements OnModuleDestroy {
  private readonly logger = new Logger(CallsService.name);

  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(CoreClientService) private readonly core: CoreCallsPort,
    @Inject(LiveKitService) private readonly livekit: LiveKitPort,
    @Inject(NotificationsClientService) private readonly notifications: NotificationsCallsPort,
    @Inject(CallsEventsService) private readonly events: CallsEventsPort,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  private mapCallSummary(
    call: {
      id: string;
      groupId: string;
      eventId: string | null;
      createdById: string;
      roomId: string;
      type: 'AUDIO' | 'VIDEO';
      status: 'PENDING' | 'ACTIVE' | 'ENDED' | 'CANCELLED';
      createdAt: Date;
      endedAt: Date | null;
      participants?: Array<{ id: string; userId: string; joinedAt: Date; leftAt: Date | null }>;
    },
    maxParticipants = defaultMaxParticipants,
    maxDurationSeconds = defaultMaxDurationSeconds,
  ) {
    return {
      callId: call.id,
      groupId: call.groupId,
      ...(call.eventId ? { eventId: call.eventId } : {}),
      createdById: call.createdById,
      roomId: call.roomId,
      type: toProtoCallType(call.type),
      status: toProtoCallStatus(call.status),
      maxParticipants,
      maxDurationSeconds,
      createdAt: toProtoTimestamp(call.createdAt),
      ...(call.endedAt ? { endedAt: toProtoTimestamp(call.endedAt) } : {}),
      participants: (call.participants ?? []).map(p => ({
        participantId: p.id,
        userId: p.userId,
        joinedAt: toProtoTimestamp(p.joinedAt),
        ...(p.leftAt ? { leftAt: toProtoTimestamp(p.leftAt) } : {}),
      })),
    };
  }

  async startCall(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = requireActor(metadata);
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const eventId = parseOptionalUuid(input.eventId, 'eventId', actor.requestId);
    const callType = fromProtoCallType(input.type, actor.requestId);

    await this.core.assertMembership(groupId, actor);
    await this.core.assertCallsFeatureEnabled(actor);
    const limits = await this.core.getCallLimits(actor);

    const callId = randomUUID();
    const roomId = buildRoomId(groupId, callId);

    const call = await this.db.call.create({
      data: {
        id: callId,
        groupId,
        eventId: eventId ?? null,
        createdById: actor.userId,
        roomId,
        type: callType,
        status: 'PENDING',
      },
    });

    await this.livekit.createRoom(roomId, limits.maxParticipants);

    await this.events.publishGroupEvent(
      groupId,
      'call:incoming',
      {
        callId: call.id,
        groupId,
        ...(eventId ? { eventId } : {}),
        startedById: actor.userId,
        type: callType,
        createdAt: call.createdAt.toISOString(),
      },
      actor.requestId,
    );

    this.logger.log(JSON.stringify({ msg: 'call_started', callId: call.id, groupId, callType, requestId: actor.requestId }));
    return {
      callId: call.id,
      roomId: call.roomId,
      status: toProtoCallStatus(call.status),
      maxParticipants: limits.maxParticipants,
      maxDurationSeconds: limits.maxDurationSeconds,
      createdAt: toProtoTimestamp(call.createdAt),
    };
  }

  async ringUsers(callId: string, recipientUserIds: string[], actorMetadata?: Metadata): Promise<number> {
    const actor = requireActor(actorMetadata);
    const call = await this.db.call.findUnique({ where: { id: callId } });
    if (!call || (call.status !== 'PENDING' && call.status !== 'ACTIVE')) return 0;

    let notified = 0;
    for (const userId of recipientUserIds) {
      if (!isUuid(userId) || userId.toLowerCase() === actor.userId) continue;
      const normalized = userId.toLowerCase();
      await this.events.publishUserEvent(
        normalized,
        'call:incoming',
        {
          callId: call.id,
          groupId: call.groupId,
          ...(call.eventId ? { eventId: call.eventId } : {}),
          startedById: call.createdById,
          type: call.type,
          createdAt: call.createdAt.toISOString(),
        },
        actor.requestId,
      );
      await this.notifications.notifyIncomingCall(normalized, call.id, actor);
      notified++;
    }
    return notified;
  }

  async joinCall(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = requireActor(metadata);
    const callId = parseUuid(input.callId, 'callId', actor.requestId);
    const now = new Date();

    const call = await this.db.call.findUnique({ where: { id: callId } });
    if (!call) throwRpc(GrpcAppError.notFound('Call not found.', actor.requestId));

    if (call.status === 'ENDED' || call.status === 'CANCELLED') {
      throwRpc(GrpcAppError.failedPrecondition('This call has already ended.', actor.requestId));
    }

    await this.core.assertMembership(call.groupId, actor);
    await this.core.assertCallsFeatureEnabled(actor);
    const limits = await this.core.getCallLimits(actor);

    const elapsedSeconds = Math.floor((now.getTime() - call.createdAt.getTime()) / 1000);
    if (elapsedSeconds >= limits.maxDurationSeconds) {
      await this.terminateCall(call.id, call.groupId, call.roomId, 'ENDED', now, actor.requestId, 'MAX_DURATION');
      throwRpc(GrpcAppError.failedPrecondition('This call has reached its maximum duration.', actor.requestId));
    }

    let participant = await this.db.callParticipant.findFirst({
      where: { callId: call.id, userId: actor.userId, leftAt: null },
    });

    if (!participant) {
      const activeCount = await this.db.callParticipant.count({
        where: { callId: call.id, leftAt: null },
      });
      if (activeCount >= limits.maxParticipants) {
        throwRpc(GrpcAppError.resourceExhausted('This call has reached its maximum participant limit.', actor.requestId));
      }

      try {
        participant = await this.db.callParticipant.create({
          data: { callId: call.id, userId: actor.userId, joinedAt: now },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          participant = await this.db.callParticipant.findFirst({
            where: { callId: call.id, userId: actor.userId, leftAt: null },
          });
        } else {
          throw error;
        }
      }
      if (!participant) {
        throwRpc(GrpcAppError.aborted('Unable to join call concurrently. Please retry.', actor.requestId));
      }
    }

    if (call.status === 'PENDING') {
      await this.db.call.updateMany({
        where: { id: call.id, status: 'PENDING' },
        data: { status: 'ACTIVE' },
      });
    }

    const livekit = await this.livekit.issueJoinToken({
      roomName: call.roomId,
      userId: actor.userId,
      callType: call.type,
    });

    await this.events.publishGroupEvent(
      call.groupId,
      'call:participant.joined',
      {
        callId: call.id,
        groupId: call.groupId,
        participantId: participant.id,
        userId: actor.userId,
        joinedAt: participant.joinedAt.toISOString(),
      },
      actor.requestId,
    );

    this.logger.log(JSON.stringify({ msg: 'call_joined', callId: call.id, groupId: call.groupId, requestId: actor.requestId }));
    return {
      participantId: participant.id,
      livekit: {
        serverUrl: livekit.serverUrl,
        roomName: livekit.roomName,
        accessToken: livekit.accessToken,
        expiresAt: toProtoTimestamp(livekit.expiresAt),
      },
      status: toProtoCallStatus('ACTIVE'),
    };
  }

  async leaveCall(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = requireActor(metadata);
    const callId = parseUuid(input.callId, 'callId', actor.requestId);
    const now = new Date();

    const call = await this.db.call.findUnique({ where: { id: callId } });
    if (!call) throwRpc(GrpcAppError.notFound('Call not found.', actor.requestId));

    const participant = await this.db.callParticipant.findFirst({
      where: { callId: call.id, userId: actor.userId, leftAt: null },
    });
    if (!participant) {
      throwRpc(GrpcAppError.notFound('Active call participation not found.', actor.requestId));
    }

    const updated = await this.db.callParticipant.updateMany({
      where: { id: participant.id, leftAt: null },
      data: { leftAt: now },
    });

    if (updated.count === 1) {
      await this.livekit.removeParticipant(call.roomId, actor.userId);
      await this.events.publishGroupEvent(
        call.groupId,
        'call:participant.left',
        {
          callId: call.id,
          groupId: call.groupId,
          participantId: participant.id,
          userId: actor.userId,
          leftAt: now.toISOString(),
        },
        actor.requestId,
      );
      this.logger.log(JSON.stringify({ msg: 'call_left', callId: call.id, groupId: call.groupId, requestId: actor.requestId }));
      const remaining = await this.db.callParticipant.count({
        where: { callId: call.id, leftAt: null },
      });
      if (remaining === 0 && (call.status === 'ACTIVE' || call.status === 'PENDING')) {
        await this.terminateCall(
          call.id,
          call.groupId,
          call.roomId,
          'ENDED',
          now,
          actor.requestId,
          'LAST_PARTICIPANT_LEFT',
        );
      }
    }

    return {
      callId: call.id,
      participantId: participant.id,
      leftAt: toProtoTimestamp(now),
    };
  }

  async endCall(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = requireActor(metadata);
    const callId = parseUuid(input.callId, 'callId', actor.requestId);
    const now = new Date();

    const call = await this.db.call.findUnique({ where: { id: callId } });
    if (!call) throwRpc(GrpcAppError.notFound('Call not found.', actor.requestId));

    if (call.createdById !== actor.userId) {
      const membership = await this.core.assertMembership(call.groupId, actor);
      if (!ADMIN_GROUP_ROLES.has(membership.groupRole)) {
        throwRpc(GrpcAppError.permissionDenied('Only the call host or a group admin can end this call.', actor.requestId));
      }
    }

    if (call.status === 'ENDED' || call.status === 'CANCELLED') {
      return {
        callId: call.id,
        status: toProtoCallStatus(call.status),
        endedAt: toProtoTimestamp(call.endedAt ?? call.updatedAt),
      };
    }

    await this.terminateCall(call.id, call.groupId, call.roomId, 'ENDED', now, actor.requestId, 'HOST_ENDED');
    return {
      callId: call.id,
      status: toProtoCallStatus('ENDED'),
      endedAt: toProtoTimestamp(now),
    };
  }

  async getCall(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = requireActor(metadata);
    const callId = parseUuid(input.callId, 'callId', actor.requestId);

    const call = await this.db.call.findUnique({
      where: { id: callId },
      include: { participants: { orderBy: { joinedAt: 'asc' } } },
    });
    if (!call) throwRpc(GrpcAppError.notFound('Call not found.', actor.requestId));

    await this.core.assertMembership(call.groupId, actor);
    const limits = await this.core.getCallLimits(actor);

    return {
      call: this.mapCallSummary(call, limits.maxParticipants, limits.maxDurationSeconds),
    };
  }

  async listCalls(input: Record<string, unknown>, metadata?: Metadata) {
    const actor = requireActor(metadata);
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const statusFilter = fromProtoCallStatus(input.status, actor.requestId);
    const page = (input.page && typeof input.page === 'object' ? input.page : {}) as { limit?: unknown; cursor?: unknown };
    const limit = parsePageLimit(page.limit, actor.requestId);
    const cursor = decodeCallCursor(page.cursor, actor.requestId);

    await this.core.assertMembership(groupId, actor);
    const limits = await this.core.getCallLimits(actor);

    const where: Prisma.CallWhereInput = {
      groupId,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await this.db.call.findMany({
      where,
      include: { participants: { orderBy: { joinedAt: 'asc' } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];

    return {
      calls: items.map(call => this.mapCallSummary(call, limits.maxParticipants, limits.maxDurationSeconds)),
      page: {
        nextCursor: hasMore && last ? encodeCallCursor({ createdAt: last.createdAt, id: last.id }) : '',
      },
    };
  }

  async processLiveKitWebhook(input: Record<string, unknown>, metadata?: Metadata) {
    const rawBody = extractRawBody(input.rawBody);
    const authorizationHeader = typeof input.authorizationHeader === 'string' ? input.authorizationHeader : '';
    const requestId = metadata?.get('x-request-id')?.[0]?.toString() ?? randomUUID();
    const now = new Date();

    const webhook = await this.livekit.verifyWebhook(rawBody, authorizationHeader);
    if (!webhook.roomName) {
      return { handled: false, eventType: webhook.event };
    }

    const call = await this.db.call.findUnique({ where: { roomId: webhook.roomName } });
    if (!call) {
      return { handled: false, eventType: webhook.event };
    }

    if (webhook.event === 'participant_joined' && webhook.participantIdentity && isUuid(webhook.participantIdentity)) {
      const userId = webhook.participantIdentity.toLowerCase();
      let participant = await this.db.callParticipant.findFirst({
        where: { callId: call.id, userId, leftAt: null },
      });
      if (!participant) {
        participant = await this.db.callParticipant.create({
          data: { callId: call.id, userId, joinedAt: now },
        });
      }
      if (call.status === 'PENDING') {
        await this.db.call.updateMany({ where: { id: call.id, status: 'PENDING' }, data: { status: 'ACTIVE' } });
      }
      await this.events.publishGroupEvent(
        call.groupId,
        'call:participant.joined',
        {
          callId: call.id,
          groupId: call.groupId,
          participantId: participant.id,
          userId,
          joinedAt: participant.joinedAt.toISOString(),
        },
        requestId,
      );
      return { handled: true, eventType: webhook.event };
    }

    if (webhook.event === 'participant_left' && webhook.participantIdentity && isUuid(webhook.participantIdentity)) {
      const userId = webhook.participantIdentity.toLowerCase();
      const participant = await this.db.callParticipant.findFirst({
        where: { callId: call.id, userId, leftAt: null },
      });
      if (participant) {
        const updated = await this.db.callParticipant.updateMany({
          where: { id: participant.id, leftAt: null },
          data: { leftAt: now },
        });
        if (updated.count === 1) {
          await this.events.publishGroupEvent(
            call.groupId,
            'call:participant.left',
            {
              callId: call.id,
              groupId: call.groupId,
              participantId: participant.id,
              userId,
              leftAt: now.toISOString(),
            },
            requestId,
          );
          const remaining = await this.db.callParticipant.count({
            where: { callId: call.id, leftAt: null },
          });
          if (remaining === 0 && (call.status === 'ACTIVE' || call.status === 'PENDING')) {
            await this.terminateCall(
              call.id,
              call.groupId,
              call.roomId,
              'ENDED',
              now,
              requestId,
              'LAST_PARTICIPANT_LEFT',
            );
          }
        }
      }
      return { handled: true, eventType: webhook.event };
    }

    if (webhook.event === 'room_finished') {
      await this.terminateCall(call.id, call.groupId, call.roomId, 'ENDED', now, requestId, 'ROOM_FINISHED', false);
      return { handled: true, eventType: webhook.event };
    }

    return { handled: false, eventType: webhook.event };
  }

  private async terminateCall(
    callId: string,
    groupId: string,
    roomId: string,
    nextStatus: 'ENDED' | 'CANCELLED',
    now: Date,
    requestId: string,
    reason: string,
    deleteLiveKitRoom = true,
    eventId?: string | null,
  ): Promise<boolean> {
    const updated = await this.db.call.updateMany({
      where: { id: callId, status: { in: ['PENDING', 'ACTIVE'] } },
      data: { status: nextStatus, endedAt: now },
    });
    if (updated.count !== 1) return false;

    await this.db.callParticipant.updateMany({
      where: { callId, leftAt: null },
      data: { leftAt: now },
    });

    if (deleteLiveKitRoom) {
      await this.livekit.deleteRoom(roomId);
    }

    await this.events.publishGroupEvent(
      groupId,
      nextStatus === 'CANCELLED' ? 'call:cancelled' : 'call:ended',
      {
        callId,
        groupId,
        status: nextStatus,
        endedAt: now.toISOString(),
        reason,
        ...(eventId ? { eventId } : {}),
      },
      requestId,
    );

    this.logger.log(JSON.stringify({ msg: 'call_terminated', callId, groupId, status: nextStatus, reason, requestId }));
    return true;
  }

  async enforceLifecycleLimits(now = new Date(), requestId = randomUUID()): Promise<LifecycleSweepResult> {
    const ringCutoff = new Date(now.getTime() - ringTimeoutSeconds * 1000);
    const pendingStale = await this.db.call.findMany({
      where: { status: 'PENDING', createdAt: { lte: ringCutoff } },
      select: { id: true, groupId: true, roomId: true, eventId: true },
      take: 100,
    });

    let cancelledPending = 0;
    for (const call of pendingStale) {
      const done = await this.terminateCall(
        call.id,
        call.groupId,
        call.roomId,
        'CANCELLED',
        now,
        requestId,
        'RING_TIMEOUT',
        true,
        call.eventId,
      );
      if (done) cancelledPending++;
    }

    const durationCutoff = new Date(now.getTime() - defaultMaxDurationSeconds * 1000);
    const activeExpired = await this.db.call.findMany({
      where: { status: 'ACTIVE', createdAt: { lte: durationCutoff } },
      select: { id: true, groupId: true, roomId: true, eventId: true },
      take: 100,
    });

    let endedExpired = 0;
    for (const call of activeExpired) {
      const done = await this.terminateCall(
        call.id,
        call.groupId,
        call.roomId,
        'ENDED',
        now,
        requestId,
        'MAX_DURATION',
        true,
        call.eventId,
      );
      if (done) endedExpired++;
    }

    return { cancelledPending, endedExpired };
  }

  async handleMembershipRevoked(groupId: string, userId: string, requestId = randomUUID()): Promise<number> {
    const now = new Date();
    const activeCalls = await this.db.call.findMany({
      where: { groupId, status: { in: ['PENDING', 'ACTIVE'] } },
      select: { id: true, roomId: true },
    });

    let removed = 0;
    for (const call of activeCalls) {
      const participant = await this.db.callParticipant.findFirst({
        where: { callId: call.id, userId, leftAt: null },
      });
      if (!participant) continue;
      const updated = await this.db.callParticipant.updateMany({
        where: { id: participant.id, leftAt: null },
        data: { leftAt: now },
      });
      if (updated.count === 1) {
        removed++;
        await this.livekit.removeParticipant(call.roomId, userId);
        await this.events.publishGroupEvent(
          groupId,
          'call:participant.left',
          { callId: call.id, groupId, participantId: participant.id, userId, leftAt: now.toISOString() },
          requestId,
        );
      }
    }
    return removed;
  }

  async handleGroupDeleted(groupId: string, requestId = randomUUID()): Promise<number> {
    const now = new Date();
    const openCalls = await this.db.call.findMany({
      where: { groupId, status: { in: ['PENDING', 'ACTIVE'] } },
      select: { id: true, roomId: true, eventId: true },
    });
    let cancelled = 0;
    for (const call of openCalls) {
      const done = await this.terminateCall(
        call.id,
        groupId,
        call.roomId,
        'CANCELLED',
        now,
        requestId,
        'GROUP_DELETED',
        true,
        call.eventId,
      );
      if (done) cancelled++;
    }
    return cancelled;
  }

  async handleEventCancelled(eventId: string, requestId = randomUUID()): Promise<number> {
    const now = new Date();
    const openCalls = await this.db.call.findMany({
      where: { eventId, status: { in: ['PENDING', 'ACTIVE'] } },
      select: { id: true, groupId: true, roomId: true },
    });
    let cancelled = 0;
    for (const call of openCalls) {
      const done = await this.terminateCall(
        call.id,
        call.groupId,
        call.roomId,
        'CANCELLED',
        now,
        requestId,
        'EVENT_CANCELLED',
        true,
        eventId,
      );
      if (done) cancelled++;
    }
    return cancelled;
  }
}
