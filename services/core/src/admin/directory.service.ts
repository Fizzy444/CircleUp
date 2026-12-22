import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  DEFAULT_PAGE_SIZE,
  GrpcAppError,
  MAX_PAGE_SIZE,
  isAccountRole,
  isUuid,
  type AccountRole,
  type ActorContext,
  type UUID,
} from '@circleup/common';
import { Prisma, PrismaClient } from '../../generated/prisma';

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;
const ACCOUNT_STATUSES = new Set(['PENDING', 'ACTIVE', 'SUSPENDED', 'DELETED']);

function toTimestamp(date: Date) {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

function clampPageLimit(raw: unknown): number {
  if (raw === undefined || raw === 0) return DEFAULT_PAGE_SIZE;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(num, MAX_PAGE_SIZE);
}

function parseUuid(value: unknown, fieldName: string, requestId: UUID): UUID {
  if (!isUuid(value)) {
    throw GrpcAppError.invalidArgument(`${fieldName} must be a valid UUID.`, requestId);
  }
  return value.toLowerCase();
}

function parseCode(value: unknown, fieldName: string, requestId: UUID): string {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument(`${fieldName} is required.`, requestId);
  }
  const normalized = value.trim().toUpperCase();
  if (!CODE_PATTERN.test(normalized)) {
    throw GrpcAppError.invalidArgument(
      `${fieldName} must be 2-32 characters using uppercase letters, digits, hyphens, or underscores.`,
      requestId,
    );
  }
  return normalized;
}

function parseName(value: unknown, fieldName: string, requestId: UUID): string {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument(`${fieldName} is required.`, requestId);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 120) {
    throw GrpcAppError.invalidArgument(`${fieldName} must be 1-120 characters.`, requestId);
  }
  return trimmed;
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

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function toRegionDto(row: { id: string; code: string; name: string; active: boolean; createdAt: Date; updatedAt: Date }) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    active: row.active,
    createdAt: toTimestamp(row.createdAt),
    updatedAt: toTimestamp(row.updatedAt),
  };
}

function toOrganizationDto(row: {
  id: string;
  regionId: string;
  code: string;
  name: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    regionId: row.regionId,
    code: row.code,
    name: row.name,
    active: row.active,
    createdAt: toTimestamp(row.createdAt),
    updatedAt: toTimestamp(row.updatedAt),
  };
}

function toAdminUserDto(row: {
  id: string;
  email: string;
  role: string;
  status: string;
  regionId: string | null;
  organizationId: string | null;
  createdAt: Date;
  profile: { displayName: string } | null;
}) {
  return {
    userId: row.id,
    email: row.email,
    displayName: row.profile?.displayName ?? 'CircleUp user',
    role: row.role,
    status: row.status,
    ...(row.regionId ? { regionId: row.regionId } : {}),
    ...(row.organizationId ? { organizationId: row.organizationId } : {}),
    createdAt: toTimestamp(row.createdAt),
  };
}

@Injectable()
export class AdminDirectoryService implements OnModuleDestroy {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  async listRegions(input: { includeInactive?: boolean; page?: { limit?: number; cursor?: string } }) {
    const limit = clampPageLimit(input.page?.limit);
    const rows = await this.db.region.findMany({
      where: input.includeInactive ? undefined : { active: true },
      orderBy: { code: 'asc' },
      take: limit + 1,
      ...(input.page?.cursor && isUuid(input.page.cursor) ? { cursor: { id: input.page.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    return {
      regions: pageRows.map(toRegionDto),
      page: { nextCursor: hasMore ? pageRows[pageRows.length - 1].id : '' },
    };
  }

  async createRegion(actor: ActorContext, input: { code?: unknown; name?: unknown }) {
    const code = parseCode(input.code, 'code', actor.requestId);
    const name = parseName(input.name, 'name', actor.requestId);
    try {
      const region = await this.db.$transaction(async tx => {
        const created = await tx.region.create({
          data: { code, name, active: true },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.userId,
            action: 'region.created',
            resourceType: 'region',
            resourceId: created.id,
            details: { code: created.code, name: created.name },
          },
        });
        return created;
      });
      return { region: toRegionDto(region) };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw GrpcAppError.alreadyExists(`Region code '${code}' already exists.`, actor.requestId);
      }
      throw error;
    }
  }

  async updateRegion(actor: ActorContext, input: { regionId?: unknown; name?: unknown; active?: unknown }) {
    const regionId = parseUuid(input.regionId, 'regionId', actor.requestId);
    const hasName = input.name !== undefined;
    const hasActive = input.active !== undefined;
    if (!hasName && !hasActive) {
      throw GrpcAppError.invalidArgument('Provide name or active status to update.', actor.requestId);
    }
    const data: { name?: string; active?: boolean } = {};
    if (hasName) data.name = parseName(input.name, 'name', actor.requestId);
    if (hasActive) {
      if (typeof input.active !== 'boolean') {
        throw GrpcAppError.invalidArgument('active must be a boolean.', actor.requestId);
      }
      data.active = input.active;
    }

    const updated = await this.db.$transaction(async tx => {
      const existing = await tx.region.findUnique({ where: { id: regionId } });
      if (!existing) {
        throw GrpcAppError.notFound('Region not found.', actor.requestId);
      }
      const next = await tx.region.update({ where: { id: regionId }, data });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'region.updated',
          resourceType: 'region',
          resourceId: next.id,
          details: data,
        },
      });
      return next;
    });

    return { region: toRegionDto(updated) };
  }

  async listOrganizations(
    actor: ActorContext,
    input: { regionId?: unknown; includeInactive?: boolean; page?: { limit?: number; cursor?: string } },
  ) {
    const limit = clampPageLimit(input.page?.limit);
    const regionId =
      input.regionId !== undefined && input.regionId !== ''
        ? parseUuid(input.regionId, 'regionId', actor.requestId)
        : undefined;

    const rows = await this.db.organization.findMany({
      where: {
        ...(regionId ? { regionId } : {}),
        ...(input.includeInactive ? {} : { active: true }),
      },
      orderBy: { code: 'asc' },
      take: limit + 1,
      ...(input.page?.cursor && isUuid(input.page.cursor) ? { cursor: { id: input.page.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    return {
      organizations: pageRows.map(toOrganizationDto),
      page: { nextCursor: hasMore ? pageRows[pageRows.length - 1].id : '' },
    };
  }

  async createOrganization(
    actor: ActorContext,
    input: { regionId?: unknown; code?: unknown; name?: unknown },
  ) {
    const regionId = parseUuid(input.regionId, 'regionId', actor.requestId);
    const code = parseCode(input.code, 'code', actor.requestId);
    const name = parseName(input.name, 'name', actor.requestId);

    try {
      const organization = await this.db.$transaction(async tx => {
        const region = await tx.region.findUnique({ where: { id: regionId } });
        if (!region) {
          throw GrpcAppError.notFound('Region not found.', actor.requestId);
        }
        if (!region.active) {
          throw GrpcAppError.failedPrecondition('Cannot create organization in an inactive region.', actor.requestId);
        }
        const created = await tx.organization.create({
          data: { regionId, code, name, active: true },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.userId,
            action: 'organization.created',
            resourceType: 'organization',
            resourceId: created.id,
            details: { regionId, code: created.code, name: created.name },
          },
        });
        return created;
      });
      return { organization: toOrganizationDto(organization) };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw GrpcAppError.alreadyExists(
          `Organization code '${code}' already exists in this region.`,
          actor.requestId,
        );
      }
      throw error;
    }
  }

  async updateOrganization(
    actor: ActorContext,
    input: { organizationId?: unknown; name?: unknown; active?: unknown },
  ) {
    const organizationId = parseUuid(input.organizationId, 'organizationId', actor.requestId);
    const hasName = input.name !== undefined;
    const hasActive = input.active !== undefined;
    if (!hasName && !hasActive) {
      throw GrpcAppError.invalidArgument('Provide name or active status to update.', actor.requestId);
    }
    const data: { name?: string; active?: boolean } = {};
    if (hasName) data.name = parseName(input.name, 'name', actor.requestId);
    if (hasActive) {
      if (typeof input.active !== 'boolean') {
        throw GrpcAppError.invalidArgument('active must be a boolean.', actor.requestId);
      }
      data.active = input.active;
    }

    const updated = await this.db.$transaction(async tx => {
      const existing = await tx.organization.findUnique({ where: { id: organizationId } });
      if (!existing) {
        throw GrpcAppError.notFound('Organization not found.', actor.requestId);
      }
      const next = await tx.organization.update({ where: { id: organizationId }, data });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'organization.updated',
          resourceType: 'organization',
          resourceId: next.id,
          details: data,
        },
      });
      return next;
    });

    return { organization: toOrganizationDto(updated) };
  }

  async listAdminUsers(
    actor: ActorContext,
    input: { role?: unknown; status?: unknown; page?: { limit?: number; cursor?: string } },
  ) {
    const limit = clampPageLimit(input.page?.limit);
    let role: AccountRole | undefined;
    if (input.role !== undefined && input.role !== '') {
      const candidate = typeof input.role === 'string' ? input.role.trim().toUpperCase() : '';
      if (!isAccountRole(candidate)) {
        throw GrpcAppError.invalidArgument('Invalid role filter.', actor.requestId);
      }
      role = candidate;
    }
    let status: string | undefined;
    if (input.status !== undefined && input.status !== '') {
      const candidate = typeof input.status === 'string' ? input.status.trim().toUpperCase() : '';
      if (!ACCOUNT_STATUSES.has(candidate)) {
        throw GrpcAppError.invalidArgument('Invalid status filter.', actor.requestId);
      }
      status = candidate;
    }

    const rows = await this.db.user.findMany({
      where: {
        ...(role ? { role } : {}),
        ...(status ? { status: status as 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'DELETED' } : {}),
      },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        regionId: true,
        organizationId: true,
        createdAt: true,
        profile: { select: { displayName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(input.page?.cursor && isUuid(input.page.cursor) ? { cursor: { id: input.page.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    return {
      users: pageRows.map(toAdminUserDto),
      page: { nextCursor: hasMore ? pageRows[pageRows.length - 1].id : '' },
    };
  }

  async updateUserRole(
    actor: ActorContext,
    input: { userId?: unknown; role?: unknown; reason?: unknown },
  ) {
    const userId = parseUuid(input.userId, 'userId', actor.requestId);
    const nextRole = typeof input.role === 'string' ? input.role.trim().toUpperCase() : '';
    if (!isAccountRole(nextRole)) {
      throw GrpcAppError.invalidArgument('Invalid account role.', actor.requestId);
    }
    const reason = parseReason(input.reason, actor.requestId);

    if (userId === actor.userId && nextRole !== 'ADMIN') {
      throw GrpcAppError.failedPrecondition('Administrators cannot demote themselves.', actor.requestId);
    }

    const updated = await this.db.$transaction(async tx => {
      const existing = await tx.user.findUnique({ where: { id: userId } });
      if (!existing) {
        throw GrpcAppError.notFound('User not found.', actor.requestId);
      }
      const next = await tx.user.update({
        where: { id: userId },
        data: { role: nextRole },
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          regionId: true,
          organizationId: true,
          createdAt: true,
          profile: { select: { displayName: true } },
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'user.role.updated',
          resourceType: 'user',
          resourceId: next.id,
          details: { previousRole: existing.role, nextRole, reason },
        },
      });
      return next;
    });

    return { user: toAdminUserDto(updated) };
  }

  async updateUserStatus(
    actor: ActorContext,
    input: { userId?: unknown; status?: unknown; reason?: unknown },
  ) {
    const userId = parseUuid(input.userId, 'userId', actor.requestId);
    const nextStatus = typeof input.status === 'string' ? input.status.trim().toUpperCase() : '';
    if (!ACCOUNT_STATUSES.has(nextStatus)) {
      throw GrpcAppError.invalidArgument('Invalid account status.', actor.requestId);
    }
    const reason = parseReason(input.reason, actor.requestId);

    if (userId === actor.userId && (nextStatus === 'SUSPENDED' || nextStatus === 'DELETED')) {
      throw GrpcAppError.failedPrecondition('Administrators cannot suspend or delete their own account.', actor.requestId);
    }

    const updated = await this.db.$transaction(async tx => {
      const existing = await tx.user.findUnique({ where: { id: userId } });
      if (!existing) {
        throw GrpcAppError.notFound('User not found.', actor.requestId);
      }
      const next = await tx.user.update({
        where: { id: userId },
        data: { status: nextStatus as 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'DELETED' },
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          regionId: true,
          organizationId: true,
          createdAt: true,
          profile: { select: { displayName: true } },
        },
      });
      if (nextStatus === 'SUSPENDED' || nextStatus === 'DELETED') {
        await tx.userSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'user.status.updated',
          resourceType: 'user',
          resourceId: next.id,
          details: { previousStatus: existing.status, nextStatus, reason },
        },
      });
      return next;
    });

    return { user: toAdminUserDto(updated) };
  }
}
