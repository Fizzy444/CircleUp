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

export type ModerationStatusName = 'OPEN' | 'REVIEWING' | 'RESOLVED' | 'DISMISSED';

const ALLOWED_TARGET_TYPES = new Set(['user', 'group', 'message', 'media', 'event', 'call', 'expense']);

const ALLOWED_TRANSITIONS: Readonly<Record<ModerationStatusName, readonly ModerationStatusName[]>> = {
  OPEN: ['REVIEWING', 'RESOLVED', 'DISMISSED'],
  REVIEWING: ['RESOLVED', 'DISMISSED'],
  RESOLVED: [],
  DISMISSED: [],
};

function toTimestamp(date: Date) {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

function toProtoStatus(status: ModerationStatusName): number {
  switch (status) {
    case 'OPEN':
      return 1;
    case 'REVIEWING':
      return 2;
    case 'RESOLVED':
      return 3;
    case 'DISMISSED':
      return 4;
  }
}

function parseProtoStatus(value: unknown, requestId: UUID, options: { allowUnspecified?: boolean } = {}): ModerationStatusName | undefined {
  if (value === undefined || value === null || value === '' || value === 0 || value === 'MODERATION_STATUS_UNSPECIFIED') {
    if (options.allowUnspecified) return undefined;
    throw GrpcAppError.invalidArgument('A valid moderation status is required.', requestId);
  }
  if (value === 1 || value === 'MODERATION_STATUS_OPEN' || value === 'OPEN') return 'OPEN';
  if (value === 2 || value === 'MODERATION_STATUS_REVIEWING' || value === 'REVIEWING') return 'REVIEWING';
  if (value === 3 || value === 'MODERATION_STATUS_RESOLVED' || value === 'RESOLVED') return 'RESOLVED';
  if (value === 4 || value === 'MODERATION_STATUS_DISMISSED' || value === 'DISMISSED') return 'DISMISSED';
  throw GrpcAppError.invalidArgument('Invalid moderation status.', requestId);
}

function parseUuid(value: unknown, fieldName: string, requestId: UUID): UUID {
  if (!isUuid(value)) {
    throw GrpcAppError.invalidArgument(`${fieldName} must be a valid UUID.`, requestId);
  }
  return value.toLowerCase();
}

function parseReason(value: unknown, requestId: UUID, min = 5, max = 1000): string {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument('Reason is required.', requestId);
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw GrpcAppError.invalidArgument(`Reason must be ${min}-${max} characters.`, requestId);
  }
  return trimmed;
}

function clampPageLimit(raw: unknown): number {
  if (raw === undefined || raw === 0) return DEFAULT_PAGE_SIZE;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(num, MAX_PAGE_SIZE);
}

function toReportSummary(row: {
  id: string;
  reporterId: string;
  targetType: string;
  targetId: string;
  reason: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    reportId: row.id,
    reporterId: row.reporterId,
    targetType: row.targetType,
    targetId: row.targetId,
    reason: row.reason,
    status: toProtoStatus(row.status as ModerationStatusName),
    createdAt: toTimestamp(row.createdAt),
    updatedAt: toTimestamp(row.updatedAt),
  };
}

function toBlockDto(row: { id: string; blockerId: string; blockedUserId: string; reason: string | null; createdAt: Date }) {
  return {
    blockId: row.id,
    blockerId: row.blockerId,
    blockedUserId: row.blockedUserId,
    ...(row.reason ? { reason: row.reason } : {}),
    createdAt: toTimestamp(row.createdAt),
  };
}

@Injectable()
export class ModerationService implements OnModuleDestroy {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  async submitReport(
    actor: ActorContext,
    input: { targetType?: unknown; targetId?: unknown; reason?: unknown },
  ) {
    const targetType = typeof input.targetType === 'string' ? input.targetType.trim().toLowerCase() : '';
    if (!ALLOWED_TARGET_TYPES.has(targetType)) {
      throw GrpcAppError.invalidArgument(
        `Unsupported report target type. Allowed: ${[...ALLOWED_TARGET_TYPES].join(', ')}.`,
        actor.requestId,
      );
    }
    const targetId = parseUuid(input.targetId, 'targetId', actor.requestId);
    const reason = parseReason(input.reason, actor.requestId, 5, 1000);

    if (targetType === 'user' && targetId === actor.userId) {
      throw GrpcAppError.invalidArgument('You cannot report your own account.', actor.requestId);
    }

    const report = await this.db.$transaction(async tx => {
      const created = await tx.report.create({
        data: {
          reporterId: actor.userId,
          targetType,
          targetId,
          reason,
          status: 'OPEN',
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'report.submitted',
          resourceType: 'report',
          resourceId: created.id,
          details: { targetType, targetId },
        },
      });
      return created;
    });

    return { reportId: report.id };
  }

  async moderateReport(
    actor: ActorContext,
    input: { reportId?: unknown; status?: unknown; reason?: unknown },
  ) {
    const reportId = parseUuid(input.reportId, 'reportId', actor.requestId);
    const nextStatus = parseProtoStatus(input.status, actor.requestId)!;
    const reason = parseReason(input.reason, actor.requestId, 3, 1000);

    const action = await this.db.$transaction(async tx => {
      const report = await tx.report.findUnique({ where: { id: reportId } });
      if (!report) {
        throw GrpcAppError.notFound('Report not found.', actor.requestId);
      }

      const currentStatus = report.status as ModerationStatusName;
      if (!ALLOWED_TRANSITIONS[currentStatus].includes(nextStatus)) {
        throw GrpcAppError.failedPrecondition(
          `Cannot transition report from ${currentStatus} to ${nextStatus}.`,
          actor.requestId,
        );
      }

      await tx.report.update({
        where: { id: reportId },
        data: { status: nextStatus },
      });
      const createdAction = await tx.moderationAction.create({
        data: {
          reportId,
          moderatorId: actor.userId,
          action: `status.${nextStatus.toLowerCase()}`,
          reason,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'report.moderated',
          resourceType: 'report',
          resourceId: reportId,
          details: { previousStatus: currentStatus, nextStatus, actionId: createdAction.id },
        },
      });
      return createdAction;
    });

    return { actionId: action.id };
  }

  async listReports(
    actor: ActorContext,
    input: { status?: unknown; page?: { limit?: number; cursor?: string } },
  ) {
    const status = parseProtoStatus(input.status, actor.requestId, { allowUnspecified: true });
    const limit = clampPageLimit(input.page?.limit);
    const rows = await this.db.report.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(input.page?.cursor && isUuid(input.page.cursor) ? { cursor: { id: input.page.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    return {
      reports: pageRows.map(toReportSummary),
      page: { nextCursor: hasMore ? pageRows[pageRows.length - 1].id : '' },
    };
  }

  async getReport(actor: ActorContext, input: { reportId?: unknown }) {
    const reportId = parseUuid(input.reportId, 'reportId', actor.requestId);
    const report = await this.db.report.findUnique({
      where: { id: reportId },
      include: { actions: { orderBy: { createdAt: 'asc' } } },
    });
    if (!report) {
      throw GrpcAppError.notFound('Report not found.', actor.requestId);
    }
    return {
      report: toReportSummary(report),
      actions: report.actions.map(entry => ({
        actionId: entry.id,
        reportId: entry.reportId,
        moderatorId: entry.moderatorId,
        action: entry.action,
        reason: entry.reason,
        createdAt: toTimestamp(entry.createdAt),
      })),
    };
  }

  async createBlock(
    actor: ActorContext,
    input: { blockedUserId?: unknown; reason?: unknown },
  ) {
    const blockedUserId = parseUuid(input.blockedUserId, 'blockedUserId', actor.requestId);
    if (blockedUserId === actor.userId) {
      throw GrpcAppError.invalidArgument('You cannot block your own account.', actor.requestId);
    }
    let reason: string | null = null;
    if (input.reason !== undefined && input.reason !== '') {
      reason = parseReason(input.reason, actor.requestId, 1, 500);
    }

    const target = await this.db.user.findUnique({
      where: { id: blockedUserId },
      select: { id: true },
    });
    if (!target) {
      throw GrpcAppError.notFound('User not found.', actor.requestId);
    }

    const block = await this.db.userBlock.upsert({
      where: {
        blockerId_blockedUserId: {
          blockerId: actor.userId,
          blockedUserId,
        },
      },
      create: {
        blockerId: actor.userId,
        blockedUserId,
        reason,
      },
      update: {
        reason,
      },
    });

    return { block: toBlockDto(block) };
  }

  async removeBlock(actor: ActorContext, input: { blockedUserId?: unknown }) {
    const blockedUserId = parseUuid(input.blockedUserId, 'blockedUserId', actor.requestId);
    const result = await this.db.userBlock.deleteMany({
      where: { blockerId: actor.userId, blockedUserId },
    });
    return { removed: result.count > 0 };
  }

  async listBlocks(actor: ActorContext, input: { page?: { limit?: number; cursor?: string } }) {
    const limit = clampPageLimit(input.page?.limit);
    const rows = await this.db.userBlock.findMany({
      where: { blockerId: actor.userId },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(input.page?.cursor && isUuid(input.page.cursor) ? { cursor: { id: input.page.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    return {
      blocks: pageRows.map(toBlockDto),
      page: { nextCursor: hasMore ? pageRows[pageRows.length - 1].id : '' },
    };
  }

  async checkBlocked(actor: ActorContext, input: { userAId?: unknown; userBId?: unknown }) {
    const userAId = parseUuid(input.userAId, 'userAId', actor.requestId);
    const userBId = parseUuid(input.userBId, 'userBId', actor.requestId);
    if (userAId === userBId) {
      return { blocked: false };
    }
    const found = await this.db.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: userAId, blockedUserId: userBId },
          { blockerId: userBId, blockedUserId: userAId },
        ],
      },
      select: { id: true },
    });
    return { blocked: Boolean(found) };
  }
}
