import { GrpcAppError } from './errors';
import type { UUID } from './identifiers';

export type AccountRole = 'USER' | 'ADMIN' | 'MODERATOR';
export type GroupRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export interface ActorContext {
  userId: UUID;
  roles: AccountRole[];
  requestId: UUID;
}

export const ACTOR_ID_HEADER = 'x-actor-id';
export const ACTOR_ROLES_HEADER = 'x-actor-roles';
export const REQUEST_ID_HEADER = 'x-request-id';
export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
export const AUTHORIZATION_HEADER = 'authorization';

export const INTERNAL_ACTOR_HEADERS = [ACTOR_ID_HEADER, ACTOR_ROLES_HEADER] as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT_ROLES: ReadonlySet<AccountRole> = new Set<AccountRole>(['USER', 'ADMIN', 'MODERATOR']);
const GROUP_ROLES: ReadonlySet<GroupRole> = new Set<GroupRole>(['OWNER', 'ADMIN', 'MEMBER']);

export function isUuid(value: unknown): value is UUID {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function isAccountRole(value: unknown): value is AccountRole {
  return typeof value === 'string' && ACCOUNT_ROLES.has(value as AccountRole);
}

export function isGroupRole(value: unknown): value is GroupRole {
  return typeof value === 'string' && GROUP_ROLES.has(value as GroupRole);
}

export interface MetadataReader {
  get(key: string): unknown;
}

export interface MetadataWriter {
  set(key: string, value: string): unknown;
}

export interface HeaderDeletable {
  delete(key: string): unknown;
}

function readSingleString(source: MetadataReader | Record<string, unknown>, key: string): string | undefined {
  let raw: unknown;
  if (typeof (source as MetadataReader).get === 'function') {
    raw = (source as MetadataReader).get(key);
  } else {
    const record = source as Record<string, unknown>;
    raw = record[key] ?? record[key.toLowerCase()];
  }
  if (Array.isArray(raw)) {
    const first = raw[0];
    return typeof first === 'string' ? first.trim() : undefined;
  }
  return typeof raw === 'string' ? raw.trim() : undefined;
}

export function parseActorRoles(raw: string | undefined): AccountRole[] | null {
  if (!raw) {
    return null;
  }
  const parts = raw
    .split(',')
    .map(part => part.trim().toUpperCase())
    .filter(Boolean);
  if (parts.length === 0) {
    return null;
  }
  const unique = new Set<AccountRole>();
  for (const part of parts) {
    if (!isAccountRole(part)) {
      return null;
    }
    unique.add(part);
  }
  return [...unique];
}

export function readRequestId(source: MetadataReader | Record<string, unknown>): UUID | undefined {
  const value = readSingleString(source, REQUEST_ID_HEADER);
  return isUuid(value) ? value.toLowerCase() : undefined;
}

export function readIdempotencyKey(source: MetadataReader | Record<string, unknown>): string | undefined {
  const value = readSingleString(source, IDEMPOTENCY_KEY_HEADER);
  return value && value.length > 0 && value.length <= 128 ? value : undefined;
}

export function extractBearerToken(authorizationHeader: string | null | undefined): string | null {
  if (typeof authorizationHeader !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  return match ? match[1] : null;
}

export function stripInternalHeaders(headers: HeaderDeletable | Record<string, unknown>): void {
  if (typeof (headers as HeaderDeletable).delete === 'function') {
    const target = headers as HeaderDeletable;
    for (const header of INTERNAL_ACTOR_HEADERS) {
      target.delete(header);
    }
    return;
  }
  const record = headers as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const lower = key.toLowerCase();
    if (lower === ACTOR_ID_HEADER || lower === ACTOR_ROLES_HEADER) {
      delete record[key];
    }
  }
}

export function applyActorMetadata(target: MetadataWriter, actor: ActorContext): void {
  target.set(ACTOR_ID_HEADER, actor.userId);
  target.set(ACTOR_ROLES_HEADER, actor.roles.join(','));
  target.set(REQUEST_ID_HEADER, actor.requestId);
}

export function parseActorContext(
  source: MetadataReader | Record<string, unknown>,
  fallbackRequestId?: UUID,
): ActorContext | null {
  const userId = readSingleString(source, ACTOR_ID_HEADER);
  const roles = parseActorRoles(readSingleString(source, ACTOR_ROLES_HEADER));
  const requestId = readRequestId(source) ?? (isUuid(fallbackRequestId) ? fallbackRequestId.toLowerCase() : undefined);
  if (!isUuid(userId) || !roles || !requestId) {
    return null;
  }
  return {
    userId: userId.toLowerCase(),
    roles,
    requestId,
  };
}

export function requireActorContext(
  source: MetadataReader | Record<string, unknown>,
  fallbackRequestId?: UUID,
): ActorContext {
  const actor = parseActorContext(source, fallbackRequestId);
  if (!actor) {
    const requestId = readRequestId(source) ?? fallbackRequestId;
    throw GrpcAppError.unauthenticated('Authentication is required.', requestId);
  }
  return actor;
}

export function hasRole(actor: Pick<ActorContext, 'roles'>, ...allowed: AccountRole[]): boolean {
  if (allowed.length === 0) {
    return true;
  }
  return allowed.some(role => actor.roles.includes(role));
}

export function assertHasRole(actor: ActorContext, ...allowed: AccountRole[]): void {
  if (!hasRole(actor, ...allowed)) {
    throw GrpcAppError.permissionDenied('You do not have permission to perform this action.', actor.requestId);
  }
}

export function hasGroupRole(actual: GroupRole | undefined | null, ...allowed: GroupRole[]): boolean {
  if (!actual || !isGroupRole(actual)) {
    return false;
  }
  if (allowed.length === 0) {
    return true;
  }
  return allowed.includes(actual);
}

export function assertHasGroupRole(
  actual: GroupRole | undefined | null,
  allowed: readonly GroupRole[],
  requestId?: UUID,
): void {
  if (!actual || !isGroupRole(actual) || (allowed.length > 0 && !allowed.includes(actual))) {
    throw GrpcAppError.permissionDenied('Insufficient group permissions.', requestId);
  }
}
