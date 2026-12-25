import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  createDomainEvent,
  GrpcAppError,
  hasRole,
  type ActorContext,
  type EventPublisher,
} from '@circleup/common';
import { Prisma, PrismaClient } from '../../generated/prisma';
import { EVENT_PUBLISHER } from '../events/events.module';
import {
  ALLOWED_GROUP_STATE_TRANSITIONS,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  fromProtoAssignableRole,
  fromProtoGroupStatus,
  parseGroupName,
  parsePageLimit,
  parseUuid,
  requireGroupStatus,
  toProtoGroupRole,
  toProtoGroupStatus,
  toProtoTimestamp,
  type GroupRoleValue,
  type GroupStatusValue,
} from './groups.types';

@Injectable()
export class GroupsService implements OnModuleDestroy {
  private readonly logger = new Logger(GroupsService.name);

  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(EVENT_PUBLISHER) private readonly events: EventPublisher,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  private async publishSafely(event: ReturnType<typeof createDomainEvent>): Promise<void> {
    await this.events.publish(event).catch(err => {
      const message = err instanceof Error ? err.message : 'unknown error';
      this.logger.warn(JSON.stringify({ msg: 'group_event_publish_failed', eventName: event.name, eventId: event.eventId, error: message }));
    });
  }

  private isPrivileged(actor: ActorContext): boolean {
    return hasRole(actor, 'ADMIN', 'MODERATOR');
  }

  async getMembership(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const userId = parseUuid(input.userId, 'userId', actor.requestId);

    const group = await this.db.group.findUnique({
      where: { id: groupId },
      select: { id: true, status: true },
    });
    if (!group || group.status === 'DELETED') {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }

    if (userId !== actor.userId && !this.isPrivileged(actor)) {
      const callerMembership = await this.db.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: actor.userId } },
        select: { id: true },
      });
      if (!callerMembership) {
        throw GrpcAppError.permissionDenied('You do not have permission to view this membership.', actor.requestId);
      }
    }

    const membership = await this.db.groupMembership.findUnique({
      where: { groupId_userId: { groupId, userId } },
      select: { id: true, role: true },
    });
    if (!membership) {
      throw GrpcAppError.notFound('Membership not found.', actor.requestId);
    }

    return {
      membershipId: membership.id,
      groupRole: membership.role,
    };
  }

  async createGroup(input: Record<string, unknown>, actor: ActorContext) {
    const name = parseGroupName(input.name, actor.requestId);

    const created = await this.db.$transaction(async tx => {
      const group = await tx.group.create({
        data: {
          name,
          ownerId: actor.userId,
          status: 'ACTIVE',
          memberships: {
            create: {
              userId: actor.userId,
              role: 'OWNER',
            },
          },
        },
        select: { id: true, status: true },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GROUP_CREATED',
          resourceType: 'Group',
          resourceId: group.id,
          details: { name } as Prisma.InputJsonValue,
        },
      });

      return group;
    });

    await this.publishSafely(
      createDomainEvent('group.member.joined', { groupId: created.id, userId: actor.userId }, { requestId: actor.requestId }),
    );

    this.logger.log(JSON.stringify({ msg: 'group_created', groupId: created.id, requestId: actor.requestId }));
    return {
      groupId: created.id,
      status: toProtoGroupStatus(created.status as GroupStatusValue),
    };
  }

  async getGroup(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);

    const group = await this.db.group.findUnique({
      where: { id: groupId },
      include: { _count: { select: { memberships: true } } },
    });
    if (!group || (group.status === 'DELETED' && !this.isPrivileged(actor))) {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }

    const myMembership = await this.db.groupMembership.findUnique({
      where: { groupId_userId: { groupId, userId: actor.userId } },
      select: { role: true },
    });
    if (!myMembership && !this.isPrivileged(actor)) {
      throw GrpcAppError.permissionDenied('You are not a member of this group.', actor.requestId);
    }

    return {
      group: {
        groupId: group.id,
        name: group.name,
        ownerId: group.ownerId,
        status: toProtoGroupStatus(group.status as GroupStatusValue),
        memberCount: group._count.memberships,
        myRole: myMembership ? toProtoGroupRole(myMembership.role as GroupRoleValue) : 0,
        createdAt: toProtoTimestamp(group.createdAt),
        updatedAt: toProtoTimestamp(group.updatedAt),
      },
    };
  }

  async listMyGroups(input: Record<string, unknown>, actor: ActorContext) {
    const statusFilter = fromProtoGroupStatus(input.status, actor.requestId);
    const page = (input.page && typeof input.page === 'object' ? input.page : {}) as { limit?: unknown; cursor?: unknown };
    const limit = parsePageLimit(page.limit, actor.requestId);
    const cursor = decodeTimeIdCursor(page.cursor, actor.requestId);

    const groupWhere: Prisma.GroupWhereInput = {
      status: statusFilter ? statusFilter : { not: 'DELETED' },
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.timestamp } },
              { createdAt: cursor.timestamp, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await this.db.groupMembership.findMany({
      where: {
        userId: actor.userId,
        group: groupWhere,
      },
      include: {
        group: {
          include: { _count: { select: { memberships: true } } },
        },
      },
      orderBy: [{ group: { createdAt: 'desc' } }, { groupId: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];

    return {
      groups: items.map(row => ({
        groupId: row.group.id,
        name: row.group.name,
        ownerId: row.group.ownerId,
        status: toProtoGroupStatus(row.group.status as GroupStatusValue),
        memberCount: row.group._count.memberships,
        myRole: toProtoGroupRole(row.role as GroupRoleValue),
        createdAt: toProtoTimestamp(row.group.createdAt),
        updatedAt: toProtoTimestamp(row.group.updatedAt),
      })),
      page: {
        nextCursor: hasMore && last ? encodeTimeIdCursor({ timestamp: last.group.createdAt, id: last.group.id }) : '',
      },
    };
  }

  async listMembers(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const page = (input.page && typeof input.page === 'object' ? input.page : {}) as { limit?: unknown; cursor?: unknown };
    const limit = parsePageLimit(page.limit, actor.requestId);
    const cursor = decodeTimeIdCursor(page.cursor, actor.requestId);

    const group = await this.db.group.findUnique({
      where: { id: groupId },
      select: { id: true, status: true },
    });
    if (!group || (group.status === 'DELETED' && !this.isPrivileged(actor))) {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }

    if (!this.isPrivileged(actor)) {
      const caller = await this.db.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: actor.userId } },
        select: { id: true },
      });
      if (!caller) {
        throw GrpcAppError.permissionDenied('You are not a member of this group.', actor.requestId);
      }
    }

    const rows = await this.db.groupMembership.findMany({
      where: {
        groupId,
        ...(cursor
          ? {
              OR: [
                { createdAt: { gt: cursor.timestamp } },
                { createdAt: cursor.timestamp, id: { gt: cursor.id } },
              ],
            }
          : {}),
      },
      include: {
        user: { select: { profile: { select: { displayName: true } } } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];

    return {
      members: items.map(row => ({
        membershipId: row.id,
        userId: row.userId,
        displayName: row.user?.profile?.displayName ?? 'CircleUp user',
        role: toProtoGroupRole(row.role as GroupRoleValue),
        joinedAt: toProtoTimestamp(row.createdAt),
      })),
      page: {
        nextCursor: hasMore && last ? encodeTimeIdCursor({ timestamp: last.createdAt, id: last.id }) : '',
      },
    };
  }

  async updateMemberRole(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const targetUserId = parseUuid(input.userId, 'userId', actor.requestId);
    const newRole = fromProtoAssignableRole(input.role, actor.requestId);

    const group = await this.db.group.findUnique({
      where: { id: groupId },
      select: { id: true, ownerId: true, status: true },
    });
    if (!group || group.status === 'DELETED') {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }

    if (group.ownerId !== actor.userId) {
      throw GrpcAppError.permissionDenied('Only the group owner can change member roles.', actor.requestId);
    }
    if (group.status !== 'ACTIVE') {
      throw GrpcAppError.failedPrecondition('Member roles can only be changed in an active group.', actor.requestId);
    }
    if (targetUserId === group.ownerId) {
      throw GrpcAppError.failedPrecondition('Cannot change the role of the group owner. Transfer ownership instead.', actor.requestId);
    }

    const updated = await this.db.$transaction(async tx => {
      const target = await tx.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: targetUserId } },
        select: { id: true, role: true },
      });
      if (!target) {
        throw GrpcAppError.notFound('Group membership not found.', actor.requestId);
      }

      const saved = await tx.groupMembership.update({
        where: { id: target.id },
        data: { role: newRole },
        select: { id: true, role: true },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GROUP_MEMBER_ROLE_UPDATED',
          resourceType: 'GroupMembership',
          resourceId: saved.id,
          details: { groupId, userId: targetUserId, previousRole: target.role, newRole } as Prisma.InputJsonValue,
        },
      });

      return saved;
    });

    this.logger.log(JSON.stringify({ msg: 'group_member_role_updated', groupId, targetUserId, newRole, requestId: actor.requestId }));
    return {
      membershipId: updated.id,
      role: toProtoGroupRole(updated.role as GroupRoleValue),
    };
  }

  async updateGroupState(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const nextStatus = requireGroupStatus(input.status, actor.requestId);

    const group = await this.db.group.findUnique({
      where: { id: groupId },
      select: { id: true, ownerId: true, status: true },
    });
    if (!group) {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }

    if (group.ownerId !== actor.userId && !hasRole(actor, 'ADMIN')) {
      throw GrpcAppError.permissionDenied('Only the group owner or a platform admin can change group state.', actor.requestId);
    }

    const currentStatus = group.status as GroupStatusValue;
    if (currentStatus === nextStatus) {
      return { groupId: group.id, status: toProtoGroupStatus(currentStatus) };
    }

    if (!ALLOWED_GROUP_STATE_TRANSITIONS[currentStatus].has(nextStatus)) {
      throw GrpcAppError.failedPrecondition(
        `Cannot transition group from ${currentStatus} to ${nextStatus}.`,
        actor.requestId,
      );
    }

    await this.db.$transaction(async tx => {
      await tx.group.update({
        where: { id: groupId },
        data: { status: nextStatus },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GROUP_STATE_UPDATED',
          resourceType: 'Group',
          resourceId: groupId,
          details: { previousStatus: currentStatus, newStatus: nextStatus } as Prisma.InputJsonValue,
        },
      });
    });

    if (nextStatus === 'DELETED') {
      await this.publishSafely(
        createDomainEvent('group.deleted', { groupId }, { requestId: actor.requestId }),
      );
    }

    this.logger.log(JSON.stringify({ msg: 'group_state_updated', groupId, from: currentStatus, to: nextStatus, requestId: actor.requestId }));
    return {
      groupId,
      status: toProtoGroupStatus(nextStatus),
    };
  }

  async removeMember(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const targetUserId = parseUuid(input.userId, 'userId', actor.requestId);

    const group = await this.db.group.findUnique({
      where: { id: groupId },
      select: { id: true, ownerId: true, status: true },
    });
    if (!group || group.status === 'DELETED') {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }
    if (group.status !== 'ACTIVE') {
      throw GrpcAppError.failedPrecondition('Members can only be removed from an active group.', actor.requestId);
    }
    if (targetUserId === actor.userId) {
      throw GrpcAppError.invalidArgument('Use leaveGroup to remove yourself from a group.', actor.requestId);
    }
    if (targetUserId === group.ownerId) {
      throw GrpcAppError.failedPrecondition('Cannot remove the group owner. Transfer ownership first.', actor.requestId);
    }

    const caller = await this.db.groupMembership.findUnique({
      where: { groupId_userId: { groupId, userId: actor.userId } },
      select: { role: true },
    });
    if (!caller || (caller.role !== 'OWNER' && caller.role !== 'ADMIN')) {
      throw GrpcAppError.permissionDenied('Only group owners and admins can remove members.', actor.requestId);
    }

    await this.db.$transaction(async tx => {
      const target = await tx.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: targetUserId } },
        select: { id: true, role: true },
      });
      if (!target) {
        throw GrpcAppError.notFound('Group membership not found.', actor.requestId);
      }
      if (caller.role === 'ADMIN' && target.role !== 'MEMBER') {
        throw GrpcAppError.permissionDenied('Admins can only remove regular members.', actor.requestId);
      }

      await tx.groupMembership.delete({ where: { id: target.id } });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GROUP_MEMBER_REMOVED',
          resourceType: 'GroupMembership',
          resourceId: target.id,
          details: { groupId, removedUserId: targetUserId, removedRole: target.role } as Prisma.InputJsonValue,
        },
      });
    });

    await this.publishSafely(
      createDomainEvent('group.member.removed', { groupId, userId: targetUserId }, { requestId: actor.requestId }),
    );

    this.logger.log(JSON.stringify({ msg: 'group_member_removed', groupId, removedUserId: targetUserId, requestId: actor.requestId }));
    return { groupId, removedUserId: targetUserId };
  }

  async transferOwnership(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const newOwnerId = parseUuid(input.newOwnerId, 'newOwnerId', actor.requestId);

    const group = await this.db.group.findUnique({
      where: { id: groupId },
      select: { id: true, ownerId: true, status: true },
    });
    if (!group || group.status === 'DELETED') {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }
    if (group.status !== 'ACTIVE') {
      throw GrpcAppError.failedPrecondition('Ownership can only be transferred in an active group.', actor.requestId);
    }
    if (group.ownerId !== actor.userId) {
      throw GrpcAppError.permissionDenied('Only the current group owner can transfer ownership.', actor.requestId);
    }
    if (newOwnerId === actor.userId) {
      throw GrpcAppError.invalidArgument('You are already the owner of this group.', actor.requestId);
    }

    await this.db.$transaction(async tx => {
      const targetMembership = await tx.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: newOwnerId } },
        select: { id: true },
      });
      if (!targetMembership) {
        throw GrpcAppError.notFound('The new owner must already be a member of the group.', actor.requestId);
      }

      const previousOwnerMembership = await tx.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: actor.userId } },
        select: { id: true },
      });

      await tx.group.update({
        where: { id: groupId },
        data: { ownerId: newOwnerId },
      });
      await tx.groupMembership.update({
        where: { id: targetMembership.id },
        data: { role: 'OWNER' },
      });
      if (previousOwnerMembership) {
        await tx.groupMembership.update({
          where: { id: previousOwnerMembership.id },
          data: { role: 'ADMIN' },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GROUP_OWNERSHIP_TRANSFERRED',
          resourceType: 'Group',
          resourceId: groupId,
          details: { previousOwnerId: actor.userId, newOwnerId } as Prisma.InputJsonValue,
        },
      });
    });

    this.logger.log(
      JSON.stringify({ msg: 'group_ownership_transferred', groupId, previousOwnerId: actor.userId, newOwnerId, requestId: actor.requestId }),
    );
    return {
      groupId,
      previousOwnerId: actor.userId,
      newOwnerId,
    };
  }

  async leaveGroup(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);

    const group = await this.db.group.findUnique({
      where: { id: groupId },
      select: { id: true, ownerId: true, status: true },
    });
    if (!group || group.status === 'DELETED') {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }
    if (group.ownerId === actor.userId) {
      throw GrpcAppError.failedPrecondition(
        'Group owners must transfer ownership or delete the group before leaving.',
        actor.requestId,
      );
    }

    await this.db.$transaction(async tx => {
      const membership = await tx.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: actor.userId } },
        select: { id: true, role: true },
      });
      if (!membership) {
        throw GrpcAppError.notFound('You are not a member of this group.', actor.requestId);
      }

      await tx.groupMembership.delete({ where: { id: membership.id } });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GROUP_MEMBER_LEFT',
          resourceType: 'GroupMembership',
          resourceId: membership.id,
          details: { groupId, previousRole: membership.role } as Prisma.InputJsonValue,
        },
      });
    });

    await this.publishSafely(
      createDomainEvent('group.member.removed', { groupId, userId: actor.userId }, { requestId: actor.requestId }),
    );

    this.logger.log(JSON.stringify({ msg: 'group_member_left', groupId, requestId: actor.requestId }));
    return { groupId, left: true };
  }
}
