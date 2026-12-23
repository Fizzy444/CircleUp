import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import {
  createDomainEvent,
  GrpcAppError,
  type ActorContext,
  type EventPublisher,
} from '@circleup/common';
import { Prisma, PrismaClient } from '../../generated/prisma';
import { EVENT_PUBLISHER } from '../events/events.module';
import {
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  parsePageLimit,
  parseUuid,
  toProtoGroupRole,
  toProtoTimestamp,
  type GroupRoleValue,
} from '../groups/groups.types';
import { RulesService } from '../rules/rules.service';

const INVITE_ADMIN_ROLES = new Set(['OWNER', 'ADMIN']);

export function hashInviteToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function generateInviteToken(): string {
  return randomBytes(32).toString('base64url');
}

function parseToken(input: unknown, requestId: string): string {
  if (typeof input !== 'string') {
    throw GrpcAppError.invalidArgument('Invitation token is required.', requestId);
  }
  const trimmed = input.trim();
  if (trimmed.length < 16 || trimmed.length > 256) {
    throw GrpcAppError.invalidArgument('Invalid invitation token format.', requestId);
  }
  return trimmed;
}

function parseFutureExpiry(input: unknown, maxSeconds: number, requestId: string, now = new Date()): Date {
  let expiresAt: Date;
  if (typeof input === 'string') {
    expiresAt = new Date(input);
  } else if (input && typeof input === 'object') {
    const ts = input as { seconds?: number | string | { toNumber(): number }; nanos?: number };
    const seconds =
      typeof ts.seconds === 'number'
        ? ts.seconds
        : typeof ts.seconds === 'string'
          ? Number(ts.seconds)
          : ts.seconds && typeof ts.seconds.toNumber === 'function'
            ? ts.seconds.toNumber()
            : Number.NaN;
    const nanos = ts.nanos ?? 0;
    expiresAt = new Date(seconds * 1000 + Math.floor(nanos / 1_000_000));
  } else {
    throw GrpcAppError.invalidArgument('expiresAt is required.', requestId);
  }

  const diffMs = expiresAt.getTime() - now.getTime();
  if (!Number.isFinite(expiresAt.getTime()) || diffMs <= 0) {
    throw GrpcAppError.invalidArgument('Invitation expiry must be in the future.', requestId);
  }
  if (diffMs > maxSeconds * 1000) {
    throw GrpcAppError.invalidArgument(
      `Invitation expiry cannot exceed ${maxSeconds} seconds from now.`,
      requestId,
    );
  }
  return expiresAt;
}

function completedYears(birthDate: Date, now: Date): number {
  let age = now.getUTCFullYear() - birthDate.getUTCFullYear();
  if (
    now.getUTCMonth() < birthDate.getUTCMonth() ||
    (now.getUTCMonth() === birthDate.getUTCMonth() && now.getUTCDate() < birthDate.getUTCDate())
  ) {
    age--;
  }
  return age;
}

@Injectable()
export class InvitationsService implements OnModuleDestroy {
  private readonly logger = new Logger(InvitationsService.name);

  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(RulesService) private readonly rules: RulesService,
    @Inject(EVENT_PUBLISHER) private readonly events: EventPublisher,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  private async getNumericRule(key: string, fallback: number, regionId?: string, organizationId?: string): Promise<number> {
    const resolved = await this.rules.resolveEffectiveMap(regionId, organizationId);
    const raw = resolved.get(key);
    return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? raw : fallback;
  }

  async inviteMember(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const now = new Date();

    const group = await this.db.group.findUnique({
      where: { id: groupId },
      select: { id: true, status: true },
    });
    if (!group || group.status === 'DELETED') {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }
    if (group.status !== 'ACTIVE') {
      throw GrpcAppError.failedPrecondition('Invitations can only be created for active groups.', actor.requestId);
    }

    const membership = await this.db.groupMembership.findUnique({
      where: { groupId_userId: { groupId, userId: actor.userId } },
      select: { role: true },
    });
    if (!membership || !INVITE_ADMIN_ROLES.has(membership.role)) {
      throw GrpcAppError.permissionDenied('Only group owners and admins can create invitations.', actor.requestId);
    }

    const user = await this.db.user.findUnique({
      where: { id: actor.userId },
      select: { regionId: true, organizationId: true },
    });
    const maxUses = await this.getNumericRule(
      'groups.inviteMaxUses',
      25,
      user?.regionId ?? undefined,
      user?.organizationId ?? undefined,
    );
    const maxExpirySeconds = await this.getNumericRule(
      'groups.inviteExpirySeconds',
      604800,
      user?.regionId ?? undefined,
      user?.organizationId ?? undefined,
    );

    const usageLimit = input.usageLimit === undefined || input.usageLimit === null || input.usageLimit === 0
      ? 1
      : Number(input.usageLimit);
    if (!Number.isInteger(usageLimit) || usageLimit < 1 || usageLimit > maxUses) {
      throw GrpcAppError.invalidArgument(`usageLimit must be an integer between 1 and ${maxUses}.`, actor.requestId);
    }

    const expiresAt = input.expiresAt
      ? parseFutureExpiry(input.expiresAt, maxExpirySeconds, actor.requestId, now)
      : new Date(now.getTime() + Math.min(maxExpirySeconds, 604800) * 1000);

    const inviteToken = generateInviteToken();
    const tokenHash = hashInviteToken(inviteToken);

    const created = await this.db.$transaction(async tx => {
      const invitation = await tx.groupInvitation.create({
        data: {
          groupId,
          createdById: actor.userId,
          tokenHash,
          expiresAt,
          usageLimit,
          usageCount: 0,
        },
        select: { id: true, expiresAt: true },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GROUP_INVITATION_CREATED',
          resourceType: 'GroupInvitation',
          resourceId: invitation.id,
          details: { groupId, usageLimit, expiresAt: expiresAt.toISOString() } as Prisma.InputJsonValue,
        },
      });

      return invitation;
    });

    this.logger.log(JSON.stringify({ msg: 'group_invitation_created', invitationId: created.id, groupId, requestId: actor.requestId }));
    return {
      invitationId: created.id,
      inviteToken,
      expiresAt: toProtoTimestamp(created.expiresAt),
    };
  }

  async acceptInvitation(input: Record<string, unknown>, actor: ActorContext) {
    const token = parseToken(input.token, actor.requestId);
    const tokenHash = hashInviteToken(token);
    const now = new Date();

    const invitation = await this.db.groupInvitation.findUnique({
      where: { tokenHash },
      include: { group: { select: { id: true, status: true } } },
    });
    if (!invitation || invitation.group.status === 'DELETED') {
      throw GrpcAppError.notFound('Invitation not found.', actor.requestId);
    }
    if (invitation.group.status !== 'ACTIVE') {
      throw GrpcAppError.failedPrecondition('This group is no longer accepting new members.', actor.requestId);
    }
    if (invitation.expiresAt <= now) {
      throw GrpcAppError.failedPrecondition('This invitation has expired.', actor.requestId);
    }
    if (invitation.usageCount >= invitation.usageLimit) {
      throw GrpcAppError.resourceExhausted('This invitation has reached its usage limit.', actor.requestId);
    }

    const user = await this.db.user.findUnique({
      where: { id: actor.userId },
      select: { id: true, status: true, dateOfBirth: true, regionId: true, organizationId: true },
    });
    if (!user || user.status !== 'ACTIVE') {
      throw GrpcAppError.unauthenticated('An active account is required to join a group.', actor.requestId);
    }

    const joinMinAge = await this.getNumericRule(
      'groups.joinMinAge',
      13,
      user.regionId ?? undefined,
      user.organizationId ?? undefined,
    );
    const age = completedYears(user.dateOfBirth, now);
    if (age < joinMinAge) {
      throw GrpcAppError.failedPrecondition(`You must be at least ${joinMinAge} years old to join this group.`, actor.requestId);
    }

    const maxGroupSize = await this.getNumericRule(
      'groups.maxSize',
      50,
      user.regionId ?? undefined,
      user.organizationId ?? undefined,
    );

    const existingMembership = await this.db.groupMembership.findUnique({
      where: { groupId_userId: { groupId: invitation.groupId, userId: actor.userId } },
      select: { id: true, role: true },
    });
    if (existingMembership) {
      return {
        groupId: invitation.groupId,
        membershipId: existingMembership.id,
        role: toProtoGroupRole(existingMembership.role as GroupRoleValue),
      };
    }

    const membership = await this.db.$transaction(async tx => {
      const currentCount = await tx.groupMembership.count({ where: { groupId: invitation.groupId } });
      if (currentCount >= maxGroupSize) {
        throw GrpcAppError.resourceExhausted('This group has reached its maximum member capacity.', actor.requestId);
      }

      const claimed = await tx.groupInvitation.updateMany({
        where: {
          id: invitation.id,
          usageCount: { lt: invitation.usageLimit },
          expiresAt: { gt: now },
        },
        data: { usageCount: { increment: 1 } },
      });
      if (claimed.count !== 1) {
        throw GrpcAppError.resourceExhausted('This invitation is no longer available.', actor.requestId);
      }

      const created = await tx.groupMembership.create({
        data: {
          groupId: invitation.groupId,
          userId: actor.userId,
          role: 'MEMBER',
        },
        select: { id: true, role: true },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GROUP_INVITATION_ACCEPTED',
          resourceType: 'GroupInvitation',
          resourceId: invitation.id,
          details: { groupId: invitation.groupId, membershipId: created.id } as Prisma.InputJsonValue,
        },
      });

      return created;
    });

    await this.events
      .publish(
        createDomainEvent(
          'group.member.joined',
          { groupId: invitation.groupId, userId: actor.userId },
          { requestId: actor.requestId },
        ),
      )
      .catch(err => {
        const message = err instanceof Error ? err.message : 'unknown error';
        this.logger.warn(JSON.stringify({ msg: 'group_member_joined_publish_failed', groupId: invitation.groupId, error: message }));
      });

    this.logger.log(
      JSON.stringify({ msg: 'group_invitation_accepted', invitationId: invitation.id, groupId: invitation.groupId, requestId: actor.requestId }),
    );
    return {
      groupId: invitation.groupId,
      membershipId: membership.id,
      role: toProtoGroupRole(membership.role as GroupRoleValue),
    };
  }

  async declineInvitation(input: Record<string, unknown>, actor: ActorContext) {
    const token = parseToken(input.token, actor.requestId);
    const tokenHash = hashInviteToken(token);
    const now = new Date();

    const invitation = await this.db.groupInvitation.findUnique({
      where: { tokenHash },
      select: { id: true, groupId: true, expiresAt: true },
    });
    if (!invitation || invitation.expiresAt <= now) {
      throw GrpcAppError.notFound('Invitation not found or expired.', actor.requestId);
    }

    await this.db.auditLog.create({
      data: {
        actorId: actor.userId,
        action: 'GROUP_INVITATION_DECLINED',
        resourceType: 'GroupInvitation',
        resourceId: invitation.id,
        details: { groupId: invitation.groupId } as Prisma.InputJsonValue,
      },
    });

    this.logger.log(
      JSON.stringify({ msg: 'group_invitation_declined', invitationId: invitation.id, groupId: invitation.groupId, requestId: actor.requestId }),
    );
    return { declined: true, groupId: invitation.groupId };
  }

  async listInvitations(input: Record<string, unknown>, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const page = (input.page && typeof input.page === 'object' ? input.page : {}) as { limit?: unknown; cursor?: unknown };
    const limit = parsePageLimit(page.limit, actor.requestId);
    const cursor = decodeTimeIdCursor(page.cursor, actor.requestId);
    const now = new Date();

    const membership = await this.db.groupMembership.findUnique({
      where: { groupId_userId: { groupId, userId: actor.userId } },
      select: { role: true },
    });
    if (!membership || !INVITE_ADMIN_ROLES.has(membership.role)) {
      throw GrpcAppError.permissionDenied('Only group owners and admins can list invitations.', actor.requestId);
    }

    const rows = await this.db.groupInvitation.findMany({
      where: {
        groupId,
        expiresAt: { gt: now },
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.timestamp } },
                { createdAt: cursor.timestamp, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];

    return {
      invitations: items.map(row => ({
        invitationId: row.id,
        groupId: row.groupId,
        createdById: row.createdById,
        usageLimit: row.usageLimit,
        usageCount: row.usageCount,
        expiresAt: toProtoTimestamp(row.expiresAt),
        createdAt: toProtoTimestamp(row.createdAt),
      })),
      page: {
        nextCursor: hasMore && last ? encodeTimeIdCursor({ timestamp: last.createdAt, id: last.id }) : '',
      },
    };
  }

  async revokeInvitation(input: Record<string, unknown>, actor: ActorContext) {
    const invitationId = parseUuid(input.invitationId, 'invitationId', actor.requestId);

    const invitation = await this.db.groupInvitation.findUnique({
      where: { id: invitationId },
      select: { id: true, groupId: true, createdById: true },
    });
    if (!invitation) {
      throw GrpcAppError.notFound('Invitation not found.', actor.requestId);
    }

    if (invitation.createdById !== actor.userId) {
      const membership = await this.db.groupMembership.findUnique({
        where: { groupId_userId: { groupId: invitation.groupId, userId: actor.userId } },
        select: { role: true },
      });
      if (!membership || !INVITE_ADMIN_ROLES.has(membership.role)) {
        throw GrpcAppError.permissionDenied('Only the invitation creator or a group admin can revoke this invitation.', actor.requestId);
      }
    }

    await this.db.$transaction(async tx => {
      await tx.groupInvitation.delete({ where: { id: invitation.id } });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GROUP_INVITATION_REVOKED',
          resourceType: 'GroupInvitation',
          resourceId: invitation.id,
          details: { groupId: invitation.groupId } as Prisma.InputJsonValue,
        },
      });
    });

    this.logger.log(JSON.stringify({ msg: 'group_invitation_revoked', invitationId: invitation.id, groupId: invitation.groupId, requestId: actor.requestId }));
    return { invitationId: invitation.id };
  }
}
