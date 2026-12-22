import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { GrpcAppError, isUuid, type ActorContext, type UUID } from '@circleup/common';
import { PrismaClient } from '../../generated/prisma';

function toTimestamp(date: Date) {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

function parseUuid(value: unknown, fieldName: string, requestId: UUID): UUID {
  if (!isUuid(value)) {
    throw GrpcAppError.invalidArgument(`${fieldName} must be a valid UUID.`, requestId);
  }
  return value.toLowerCase();
}

function parseReason(value: unknown, requestId: UUID): string {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument('Reason is required.', requestId);
  }
  const trimmed = value.trim();
  if (trimmed.length < 3 || trimmed.length > 500) {
    throw GrpcAppError.invalidArgument('Reason must be 3-500 characters.', requestId);
  }
  return trimmed;
}

@Injectable()
export class AdminOpsService implements OnModuleDestroy {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  async getUserDetails(actor: ActorContext, input: { userId?: unknown }) {
    const userId = parseUuid(input.userId, 'userId', actor.requestId);
    const now = new Date();
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        dateOfBirth: true,
        regionId: true,
        organizationId: true,
        createdAt: true,
        profile: { select: { displayName: true } },
        _count: {
          select: {
            sessions: { where: { revokedAt: null, expiresAt: { gt: now } } },
            memberships: true,
          },
        },
      },
    });
    if (!user) {
      throw GrpcAppError.notFound('User not found.', actor.requestId);
    }

    return {
      user: {
        userId: user.id,
        email: user.email,
        displayName: user.profile?.displayName ?? 'CircleUp user',
        role: user.role,
        status: user.status,
        dateOfBirth: user.dateOfBirth.toISOString().slice(0, 10),
        ...(user.regionId ? { regionId: user.regionId } : {}),
        ...(user.organizationId ? { organizationId: user.organizationId } : {}),
        activeSessionCount: user._count.sessions,
        groupCount: user._count.memberships,
        createdAt: toTimestamp(user.createdAt),
      },
    };
  }

  async revokeUserSessions(actor: ActorContext, input: { userId?: unknown; reason?: unknown }) {
    const userId = parseUuid(input.userId, 'userId', actor.requestId);
    const reason = parseReason(input.reason, actor.requestId);

    const revokedCount = await this.db.$transaction(async tx => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) {
        throw GrpcAppError.notFound('User not found.', actor.requestId);
      }
      const result = await tx.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'user.sessions.revoked',
          resourceType: 'user',
          resourceId: userId,
          details: { revokedCount: result.count, reason },
        },
      });
      return result.count;
    });

    return { revokedCount };
  }

  async forceVerifyEmail(actor: ActorContext, input: { userId?: unknown; reason?: unknown }) {
    const userId = parseUuid(input.userId, 'userId', actor.requestId);
    const reason = parseReason(input.reason, actor.requestId);

    const updated = await this.db.$transaction(async tx => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, status: true },
      });
      if (!user) {
        throw GrpcAppError.notFound('User not found.', actor.requestId);
      }
      if (user.status !== 'PENDING') {
        throw GrpcAppError.failedPrecondition(
          `Only PENDING accounts can be manually verified (current status: ${user.status}).`,
          actor.requestId,
        );
      }
      const next = await tx.user.update({
        where: { id: userId },
        data: { status: 'ACTIVE' },
        select: { id: true, status: true },
      });
      await tx.verificationToken.updateMany({
        where: { userId, purpose: 'EMAIL', usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'user.email.force_verified',
          resourceType: 'user',
          resourceId: userId,
          details: { previousStatus: user.status, nextStatus: next.status, reason },
        },
      });
      return next;
    });

    return { userId: updated.id, status: updated.status };
  }

  async getGroupMembers(actor: ActorContext, input: { groupId?: unknown }) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const group = await this.db.group.findUnique({
      where: { id: groupId },
      select: {
        id: true,
        ownerId: true,
        memberships: {
          orderBy: { createdAt: 'asc' },
          select: {
            userId: true,
            role: true,
            createdAt: true,
            user: { select: { profile: { select: { displayName: true } } } },
          },
        },
      },
    });
    if (!group) {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }
    return {
      groupId: group.id,
      ownerId: group.ownerId,
      members: group.memberships.map(member => ({
        userId: member.userId,
        displayName: member.user.profile?.displayName ?? 'CircleUp user',
        role: member.role,
        joinedAt: toTimestamp(member.createdAt),
      })),
    };
  }

  async removeGroupMember(
    actor: ActorContext,
    input: { groupId?: unknown; userId?: unknown; reason?: unknown },
  ) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const userId = parseUuid(input.userId, 'userId', actor.requestId);
    const reason = parseReason(input.reason, actor.requestId);

    const removed = await this.db.$transaction(async tx => {
      const group = await tx.group.findUnique({
        where: { id: groupId },
        select: { id: true, ownerId: true },
      });
      if (!group) {
        throw GrpcAppError.notFound('Group not found.', actor.requestId);
      }
      if (group.ownerId === userId) {
        throw GrpcAppError.failedPrecondition(
          'Transfer group ownership before removing the current owner.',
          actor.requestId,
        );
      }
      const deleted = await tx.groupMembership.deleteMany({
        where: { groupId, userId },
      });
      if (deleted.count > 0) {
        await tx.auditLog.create({
          data: {
            actorId: actor.userId,
            action: 'group.member.admin_removed',
            resourceType: 'group',
            resourceId: groupId,
            details: { removedUserId: userId, reason },
          },
        });
      }
      return deleted.count > 0;
    });

    return { removed };
  }

  async transferGroupOwnership(
    actor: ActorContext,
    input: { groupId?: unknown; newOwnerId?: unknown; reason?: unknown },
  ) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const newOwnerId = parseUuid(input.newOwnerId, 'newOwnerId', actor.requestId);
    const reason = parseReason(input.reason, actor.requestId);

    return this.db.$transaction(async tx => {
      const group = await tx.group.findUnique({
        where: { id: groupId },
        select: { id: true, ownerId: true },
      });
      if (!group) {
        throw GrpcAppError.notFound('Group not found.', actor.requestId);
      }
      if (group.ownerId === newOwnerId) {
        throw GrpcAppError.invalidArgument('Selected user is already the group owner.', actor.requestId);
      }
      const newOwnerMembership = await tx.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: newOwnerId } },
      });
      if (!newOwnerMembership) {
        throw GrpcAppError.failedPrecondition(
          'The new owner must already be a member of the group.',
          actor.requestId,
        );
      }

      const previousOwnerId = group.ownerId;
      await tx.group.update({
        where: { id: groupId },
        data: { ownerId: newOwnerId },
      });
      await tx.groupMembership.update({
        where: { groupId_userId: { groupId, userId: newOwnerId } },
        data: { role: 'OWNER' },
      });
      await tx.groupMembership.updateMany({
        where: { groupId, userId: previousOwnerId },
        data: { role: 'ADMIN' },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'group.ownership.transferred',
          resourceType: 'group',
          resourceId: groupId,
          details: { previousOwnerId, newOwnerId, reason },
        },
      });

      return { groupId, previousOwnerId, newOwnerId };
    });
  }
}
