import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  DEFAULT_PAGE_SIZE,
  GrpcAppError,
  MAX_PAGE_SIZE,
  isUuid,
  type ActorContext,
  type UUID,
} from '@circleup/common';
import { PrismaClient } from '../../generated/prisma';

function toTimestamp(date: Date) {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

function parseProtoTimestamp(value: unknown, fieldName: string, requestId: UUID): Date | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as { seconds?: number | string | bigint; nanos?: number };
  if (record.seconds === undefined && record.nanos === undefined) return undefined;
  const seconds = Number(record.seconds ?? 0);
  const nanos = Number(record.nanos ?? 0);
  if (!Number.isFinite(seconds) || !Number.isFinite(nanos) || nanos < 0 || nanos >= 1_000_000_000) {
    throw GrpcAppError.invalidArgument(`${fieldName} is not a valid timestamp.`, requestId);
  }
  const date = new Date(seconds * 1000 + Math.floor(nanos / 1_000_000));
  if (!Number.isFinite(date.getTime())) {
    throw GrpcAppError.invalidArgument(`${fieldName} is not a valid timestamp.`, requestId);
  }
  return date;
}

function clampPageLimit(raw: unknown): number {
  if (raw === undefined || raw === 0) return DEFAULT_PAGE_SIZE;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(num, MAX_PAGE_SIZE);
}

function parseOptionalUuid(value: unknown, fieldName: string, requestId: UUID): UUID | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (!isUuid(value)) {
    throw GrpcAppError.invalidArgument(`${fieldName} must be a valid UUID.`, requestId);
  }
  return value.toLowerCase();
}

function toAuditEntryDto(row: {
  id: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  details: unknown;
  createdAt: Date;
}) {
  return {
    id: row.id,
    ...(row.actorId ? { actorId: row.actorId } : {}),
    action: row.action,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    detailsJson: JSON.stringify(row.details ?? {}),
    createdAt: toTimestamp(row.createdAt),
  };
}

@Injectable()
export class AuditService implements OnModuleDestroy {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  async listAuditLogIds(input: { page?: { limit?: number; cursor?: string } }) {
    const limit = clampPageLimit(input.page?.limit);
    const rows = await this.db.auditLog.findMany({
      select: { id: true },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(input.page?.cursor && isUuid(input.page.cursor) ? { cursor: { id: input.page.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    return {
      auditLogIds: pageRows.map(row => row.id),
      page: { nextCursor: hasMore ? pageRows[pageRows.length - 1].id : '' },
    };
  }

  async queryAuditLogs(
    actor: ActorContext,
    input: {
      actorId?: unknown;
      action?: unknown;
      resourceType?: unknown;
      resourceId?: unknown;
      since?: unknown;
      until?: unknown;
      page?: { limit?: number; cursor?: string };
    },
  ) {
    const actorId = parseOptionalUuid(input.actorId, 'actorId', actor.requestId);
    const resourceId = parseOptionalUuid(input.resourceId, 'resourceId', actor.requestId);
    const action = typeof input.action === 'string' && input.action.trim() ? input.action.trim() : undefined;
    const resourceType =
      typeof input.resourceType === 'string' && input.resourceType.trim()
        ? input.resourceType.trim().toLowerCase()
        : undefined;
    const since = parseProtoTimestamp(input.since, 'since', actor.requestId);
    const until = parseProtoTimestamp(input.until, 'until', actor.requestId);
    if (since && until && since > until) {
      throw GrpcAppError.invalidArgument('since must be earlier than or equal to until.', actor.requestId);
    }

    const limit = clampPageLimit(input.page?.limit);
    const rows = await this.db.auditLog.findMany({
      where: {
        ...(actorId ? { actorId } : {}),
        ...(action ? { action } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(since || until
          ? {
              createdAt: {
                ...(since ? { gte: since } : {}),
                ...(until ? { lte: until } : {}),
              },
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(input.page?.cursor && isUuid(input.page.cursor) ? { cursor: { id: input.page.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    return {
      entries: pageRows.map(toAuditEntryDto),
      page: { nextCursor: hasMore ? pageRows[pageRows.length - 1].id : '' },
    };
  }

  async getDashboardSummary() {
    const now = new Date();
    const [
      totalUsers,
      activeUsers,
      pendingUsers,
      suspendedUsers,
      totalGroups,
      openReports,
      reviewingReports,
      activeSessions,
      recentLogs,
    ] = await Promise.all([
      this.db.user.count(),
      this.db.user.count({ where: { status: 'ACTIVE' } }),
      this.db.user.count({ where: { status: 'PENDING' } }),
      this.db.user.count({ where: { status: 'SUSPENDED' } }),
      this.db.group.count(),
      this.db.report.count({ where: { status: 'OPEN' } }),
      this.db.report.count({ where: { status: 'REVIEWING' } }),
      this.db.userSession.count({ where: { revokedAt: null, expiresAt: { gt: now } } }),
      this.db.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 10 }),
    ]);

    return {
      totalUsers,
      activeUsers,
      pendingUsers,
      suspendedUsers,
      totalGroups,
      openReports,
      reviewingReports,
      activeSessions,
      recentAuditLogs: recentLogs.map(toAuditEntryDto),
      generatedAt: toTimestamp(now),
    };
  }

  async listGroups(
    actor: ActorContext,
    input: { ownerId?: unknown; page?: { limit?: number; cursor?: string } },
  ) {
    const ownerId = parseOptionalUuid(input.ownerId, 'ownerId', actor.requestId);
    const limit = clampPageLimit(input.page?.limit);
    const now = new Date();

    const rows = await this.db.group.findMany({
      where: ownerId ? { ownerId } : undefined,
      include: {
        _count: {
          select: {
            memberships: true,
            invitations: { where: { expiresAt: { gt: now } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(input.page?.cursor && isUuid(input.page.cursor) ? { cursor: { id: input.page.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    return {
      groups: pageRows.map(row => ({
        groupId: row.id,
        name: row.name,
        ownerId: row.ownerId,
        memberCount: row._count.memberships,
        activeInvitationCount: row._count.invitations,
        createdAt: toTimestamp(row.createdAt),
        updatedAt: toTimestamp(row.updatedAt),
      })),
      page: { nextCursor: hasMore ? pageRows[pageRows.length - 1].id : '' },
    };
  }

  async getGroupOverview(actor: ActorContext, input: { groupId?: unknown }) {
    if (!isUuid(input.groupId)) {
      throw GrpcAppError.invalidArgument('groupId must be a valid UUID.', actor.requestId);
    }
    const groupId = input.groupId.toLowerCase();
    const now = new Date();

    const row = await this.db.group.findUnique({
      where: { id: groupId },
      include: {
        _count: {
          select: {
            memberships: true,
            invitations: { where: { expiresAt: { gt: now } } },
          },
        },
      },
    });
    if (!row) {
      throw GrpcAppError.notFound('Group not found.', actor.requestId);
    }

    return {
      group: {
        groupId: row.id,
        name: row.name,
        ownerId: row.ownerId,
        memberCount: row._count.memberships,
        activeInvitationCount: row._count.invitations,
        createdAt: toTimestamp(row.createdAt),
        updatedAt: toTimestamp(row.updatedAt),
      },
    };
  }
}
