import { DEFAULT_PAGE_SIZE, GrpcAppError, isUuid, MAX_PAGE_SIZE, type UUID } from '@circleup/common';

export type GroupStatusValue = 'ACTIVE' | 'ARCHIVED' | 'DELETED';
export type GroupRoleValue = 'OWNER' | 'ADMIN' | 'MEMBER';

export const GroupStatusProto = {
  UNSPECIFIED: 0,
  ACTIVE: 1,
  ARCHIVED: 2,
  DELETED: 3,
} as const;

export const GroupRoleProto = {
  UNSPECIFIED: 0,
  OWNER: 1,
  ADMIN: 2,
  MEMBER: 3,
} as const;

export function toProtoGroupStatus(value: GroupStatusValue): number {
  return GroupStatusProto[value];
}

export function toProtoGroupRole(value: GroupRoleValue): number {
  return GroupRoleProto[value];
}

export function fromProtoGroupStatus(value: unknown, requestId: UUID): GroupStatusValue | undefined {
  if (value === undefined || value === null || value === 0 || value === GroupStatusProto.UNSPECIFIED || value === '') {
    return undefined;
  }
  if (value === GroupStatusProto.ACTIVE || value === 'GROUP_STATUS_ACTIVE' || value === 'ACTIVE') return 'ACTIVE';
  if (value === GroupStatusProto.ARCHIVED || value === 'GROUP_STATUS_ARCHIVED' || value === 'ARCHIVED') {
    return 'ARCHIVED';
  }
  if (value === GroupStatusProto.DELETED || value === 'GROUP_STATUS_DELETED' || value === 'DELETED') return 'DELETED';
  throw GrpcAppError.invalidArgument('Invalid group status.', requestId);
}

export function requireGroupStatus(value: unknown, requestId: UUID): GroupStatusValue {
  const parsed = fromProtoGroupStatus(value, requestId);
  if (!parsed) {
    throw GrpcAppError.invalidArgument('Group status must be ACTIVE, ARCHIVED, or DELETED.', requestId);
  }
  return parsed;
}

export function fromProtoAssignableRole(value: unknown, requestId: UUID): 'ADMIN' | 'MEMBER' {
  if (value === GroupRoleProto.ADMIN || value === 'GROUP_ROLE_ADMIN' || value === 'ADMIN') return 'ADMIN';
  if (value === GroupRoleProto.MEMBER || value === 'GROUP_ROLE_MEMBER' || value === 'MEMBER') return 'MEMBER';
  if (value === GroupRoleProto.OWNER || value === 'GROUP_ROLE_OWNER' || value === 'OWNER') {
    throw GrpcAppError.invalidArgument('Use ownership transfer to assign the OWNER role.', requestId);
  }
  throw GrpcAppError.invalidArgument('Role must be ADMIN or MEMBER.', requestId);
}

export function parseUuid(value: unknown, fieldName: string, requestId: UUID): UUID {
  if (!isUuid(value)) {
    throw GrpcAppError.invalidArgument(`${fieldName} must be a valid UUID.`, requestId);
  }
  return value.toLowerCase();
}

export function parseGroupName(value: unknown, requestId: UUID): string {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument('Group name is required.', requestId);
  }
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 80) {
    throw GrpcAppError.invalidArgument('Group name must be between 1 and 80 characters.', requestId);
  }
  return trimmed;
}

export function toProtoTimestamp(date: Date): { seconds: number; nanos: number } {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

export function parsePageLimit(input: unknown, requestId: UUID): number {
  if (input === undefined || input === null || input === 0) return DEFAULT_PAGE_SIZE;
  if (typeof input !== 'number' || !Number.isInteger(input) || input < 1 || input > MAX_PAGE_SIZE) {
    throw GrpcAppError.invalidArgument(`Page limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`, requestId);
  }
  return input;
}

export interface TimeIdCursor {
  timestamp: Date;
  id: UUID;
}

export function encodeTimeIdCursor(cursor: TimeIdCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.timestamp.toISOString(), id: cursor.id }), 'utf8').toString('base64url');
}

export function decodeTimeIdCursor(raw: unknown, requestId: UUID): TimeIdCursor | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') throw GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId);
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { t?: unknown; id?: unknown };
    if (typeof parsed.t !== 'string' || !isUuid(parsed.id)) {
      throw GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId);
    }
    const timestamp = new Date(parsed.t);
    if (!Number.isFinite(timestamp.getTime())) {
      throw GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId);
    }
    return { timestamp, id: parsed.id.toLowerCase() };
  } catch (error) {
    if (error instanceof GrpcAppError) throw error;
    throw GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId);
  }
}

export const ALLOWED_GROUP_STATE_TRANSITIONS: Readonly<Record<GroupStatusValue, ReadonlySet<GroupStatusValue>>> = {
  ACTIVE: new Set<GroupStatusValue>(['ARCHIVED', 'DELETED']),
  ARCHIVED: new Set<GroupStatusValue>(['ACTIVE', 'DELETED']),
  DELETED: new Set<GroupStatusValue>(),
};
