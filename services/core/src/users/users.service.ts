import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, GrpcAppError, hasRole, isUuid } from '@circleup/common';
import { PrismaClient } from '../../generated/prisma';
import { ActiveAccountService } from '../auth/active-account.service';

export interface GrpcTimestamp {
  seconds: number;
  nanos: number;
}

export interface GetUserResponse {
  userId: string;
  displayName: string;
  accountStatus: string;
}

export interface GetMeResponse {
  userId: string;
  email: string;
  displayName: string;
  avatarKey?: string;
  accountStatus: string;
  accountRole: string;
  dateOfBirth: string;
  regionId?: string;
  organizationId?: string;
  createdAt: GrpcTimestamp;
}

export interface UpdateProfileResponse {
  userId: string;
  displayName: string;
  avatarKey?: string;
  updatedAt: GrpcTimestamp;
}

const AVATAR_KEY_PATTERN = /^[A-Za-z0-9/_\-.]{1,256}$/;

function toGrpcTimestamp(date: Date): GrpcTimestamp {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

function validateDisplayName(value: unknown, requestId: string): string {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument('Display name must contain 1–80 characters.', requestId);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80) {
    throw GrpcAppError.invalidArgument('Display name must contain 1–80 characters.', requestId);
  }
  return trimmed;
}

function validateAvatarKey(value: unknown, requestId: string): string {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument('Invalid avatar key.', requestId);
  }
  const trimmed = value.trim();
  if (
    !AVATAR_KEY_PATTERN.test(trimmed) ||
    trimmed.startsWith('/') ||
    trimmed.includes('..') ||
    trimmed.includes('//')
  ) {
    throw GrpcAppError.invalidArgument('Invalid avatar key.', requestId);
  }
  return trimmed;
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(ActiveAccountService) private readonly activeAccount: ActiveAccountService,
  ) {}

  async getUser(input: { userId?: unknown }, actor: ActorContext): Promise<GetUserResponse> {
    if (!isUuid(input.userId)) {
      throw GrpcAppError.invalidArgument('A valid userId is required.', actor.requestId);
    }
    const targetUserId = input.userId.toLowerCase();

    await this.activeAccount.assertActive(actor.userId, { requestId: actor.requestId });

    const isSelf = targetUserId === actor.userId;
    const isPrivileged = hasRole(actor, 'ADMIN', 'MODERATOR');
    if (!isSelf && !isPrivileged) {
      throw GrpcAppError.permissionDenied('You do not have permission to view this user.', actor.requestId);
    }

    const user = await this.db.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        status: true,
        profile: { select: { displayName: true } },
      },
    });
    if (!user) {
      throw GrpcAppError.notFound('User not found.', actor.requestId);
    }

    return {
      userId: user.id,
      displayName: user.profile?.displayName ?? '',
      accountStatus: user.status,
    };
  }

  async getMe(actor: ActorContext): Promise<GetMeResponse> {
    await this.activeAccount.assertActive(actor.userId, { requestId: actor.requestId });

    const user = await this.db.user.findUnique({
      where: { id: actor.userId },
      select: {
        id: true,
        email: true,
        status: true,
        role: true,
        dateOfBirth: true,
        regionId: true,
        organizationId: true,
        createdAt: true,
        profile: { select: { displayName: true, avatarKey: true } },
      },
    });
    if (!user) {
      throw GrpcAppError.unauthenticated('Your session has expired. Sign in again.', actor.requestId);
    }

    return {
      userId: user.id,
      email: user.email,
      displayName: user.profile?.displayName ?? '',
      ...(user.profile?.avatarKey ? { avatarKey: user.profile.avatarKey } : {}),
      accountStatus: user.status,
      accountRole: user.role,
      dateOfBirth: user.dateOfBirth.toISOString().slice(0, 10),
      ...(user.regionId ? { regionId: user.regionId } : {}),
      ...(user.organizationId ? { organizationId: user.organizationId } : {}),
      createdAt: toGrpcTimestamp(user.createdAt),
    };
  }

  async updateProfile(
    input: { displayName?: unknown; avatarKey?: unknown; clearAvatar?: unknown },
    actor: ActorContext,
  ): Promise<UpdateProfileResponse> {
    const clearAvatar = input.clearAvatar === true;
    const hasDisplayName = input.displayName !== undefined;
    const hasAvatarKey = input.avatarKey !== undefined;

    if (!hasDisplayName && !hasAvatarKey && !clearAvatar) {
      throw GrpcAppError.invalidArgument('Provide at least one profile field to update.', actor.requestId);
    }
    if (clearAvatar && hasAvatarKey) {
      throw GrpcAppError.invalidArgument('Cannot set avatarKey and clearAvatar at the same time.', actor.requestId);
    }

    const displayName = hasDisplayName ? validateDisplayName(input.displayName, actor.requestId) : undefined;
    const avatarKey = hasAvatarKey ? validateAvatarKey(input.avatarKey, actor.requestId) : undefined;

    await this.activeAccount.assertActive(actor.userId, { requestId: actor.requestId });

    const profile = await this.db.userProfile.upsert({
      where: { userId: actor.userId },
      update: {
        ...(displayName !== undefined ? { displayName } : {}),
        ...(clearAvatar ? { avatarKey: null } : avatarKey !== undefined ? { avatarKey } : {}),
      },
      create: {
        userId: actor.userId,
        displayName: displayName ?? 'CircleUp user',
        avatarKey: clearAvatar ? null : avatarKey ?? null,
      },
      select: {
        userId: true,
        displayName: true,
        avatarKey: true,
        updatedAt: true,
      },
    });

    return {
      userId: profile.userId,
      displayName: profile.displayName,
      ...(profile.avatarKey ? { avatarKey: profile.avatarKey } : {}),
      updatedAt: toGrpcTimestamp(profile.updatedAt),
    };
  }
}
