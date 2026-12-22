import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { GrpcAppError, hasRole, type ActorContext } from '@circleup/common';
import { PrismaClient } from '../../generated/prisma';
import {
  GUARDIAN_AUTHORIZER,
  parseCategory,
  parseProtoChannel,
  parseUserUuid,
  toProtoChannelNumber,
  type GuardianAuthorizationPort,
  type NotificationChannel,
} from './preferences.types';

export interface PreferenceRow {
  id: string;
  userId: string;
  channel: NotificationChannel;
  category: string;
  enabled: boolean;
  guardianLocked: boolean;
  lockedById: string | null;
  lockedAt: Date | null;
  updatedAt: Date;
}

function toTimestamp(date: Date | null | undefined) {
  if (!date) return undefined;
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

function toPreferenceDto(row: PreferenceRow) {
  return {
    id: row.id,
    userId: row.userId,
    channel: toProtoChannelNumber(row.channel),
    category: row.category,
    enabled: row.enabled,
    guardianLocked: row.guardianLocked,
    ...(row.lockedById ? { lockedById: row.lockedById } : {}),
    ...(row.lockedAt ? { lockedAt: toTimestamp(row.lockedAt) } : {}),
    updatedAt: toTimestamp(row.updatedAt),
  };
}

@Injectable()
export class PreferencesService implements OnModuleDestroy {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(GUARDIAN_AUTHORIZER) private readonly guardianAuthorizer: GuardianAuthorizationPort,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  async getPreferences(actor: ActorContext, input: { userId?: unknown }) {
    const targetUserId =
      input.userId !== undefined && input.userId !== ''
        ? parseUserUuid(input.userId, 'userId', actor.requestId)
        : actor.userId;

    if (targetUserId !== actor.userId && !hasRole(actor, 'ADMIN', 'MODERATOR')) {
      throw GrpcAppError.permissionDenied('You do not have permission to view these preferences.', actor.requestId);
    }

    const rows = (await this.db.notificationPreference.findMany({
      where: { userId: targetUserId },
      orderBy: [{ category: 'asc' }, { channel: 'asc' }],
    })) as PreferenceRow[];

    return {
      preferences: rows.map(toPreferenceDto),
    };
  }

  async updatePreference(actor: ActorContext, input: { channel?: unknown; category?: unknown; enabled?: unknown }) {
    const channel = parseProtoChannel(input.channel, actor.requestId);
    const category = parseCategory(input.category, actor.requestId);
    if (typeof input.enabled !== 'boolean') {
      throw GrpcAppError.invalidArgument('enabled must be a boolean.', actor.requestId);
    }

    const existing = (await this.db.notificationPreference.findUnique({
      where: {
        userId_channel_category: {
          userId: actor.userId,
          channel,
          category,
        },
      },
    })) as PreferenceRow | null;

    if (existing?.guardianLocked && existing.enabled !== input.enabled) {
      throw GrpcAppError.failedPrecondition(
        'This notification preference is locked by a guardian and cannot be changed.',
        actor.requestId,
      );
    }

    if (existing?.guardianLocked) {
      return { preference: toPreferenceDto(existing) };
    }

    const updated = (await this.db.notificationPreference.upsert({
      where: {
        userId_channel_category: {
          userId: actor.userId,
          channel,
          category,
        },
      },
      create: {
        userId: actor.userId,
        channel,
        category,
        enabled: input.enabled,
        guardianLocked: false,
        lockedById: null,
        lockedAt: null,
      },
      update: {
        enabled: input.enabled,
      },
    })) as PreferenceRow;

    return { preference: toPreferenceDto(updated) };
  }

  async setGuardianLock(
    actor: ActorContext,
    input: { userId?: unknown; channel?: unknown; category?: unknown; locked?: unknown; enabled?: unknown },
  ) {
    const targetUserId = parseUserUuid(input.userId, 'userId', actor.requestId);
    const allowed = await this.guardianAuthorizer.canManageGuardianLock(actor, targetUserId);
    if (!allowed) {
      throw GrpcAppError.permissionDenied(
        'You do not have permission to manage guardian locks for this user.',
        actor.requestId,
      );
    }

    const channel = parseProtoChannel(input.channel, actor.requestId);
    const category = parseCategory(input.category, actor.requestId);
    if (typeof input.locked !== 'boolean') {
      throw GrpcAppError.invalidArgument('locked must be a boolean.', actor.requestId);
    }
    if (input.enabled !== undefined && typeof input.enabled !== 'boolean') {
      throw GrpcAppError.invalidArgument('enabled must be a boolean when provided.', actor.requestId);
    }

    const now = new Date();
    const lockFields = input.locked
      ? { guardianLocked: true, lockedById: actor.userId, lockedAt: now }
      : { guardianLocked: false, lockedById: null, lockedAt: null };

    const updated = (await this.db.notificationPreference.upsert({
      where: {
        userId_channel_category: {
          userId: targetUserId,
          channel,
          category,
        },
      },
      create: {
        userId: targetUserId,
        channel,
        category,
        enabled: input.enabled ?? true,
        ...lockFields,
      },
      update: {
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...lockFields,
      },
    })) as PreferenceRow;

    return { preference: toPreferenceDto(updated) };
  }

  async checkPreference(input: { userId?: unknown; channel?: unknown; category?: unknown }) {
    const userId = parseUserUuid(input.userId, 'userId');
    const channel = parseProtoChannel(input.channel);
    const category = parseCategory(input.category);

    const existing = (await this.db.notificationPreference.findUnique({
      where: {
        userId_channel_category: { userId, channel, category },
      },
    })) as PreferenceRow | null;

    if (!existing) {
      return {
        allowed: true,
        enabled: true,
        guardianLocked: false,
      };
    }

    return {
      allowed: existing.enabled,
      enabled: existing.enabled,
      guardianLocked: existing.guardianLocked,
    };
  }
}
