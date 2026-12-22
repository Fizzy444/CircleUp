import { Metadata, status } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';

export const CORE_GRPC = 'CORE_GRPC';

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export const SharingStatusProto = {
  UNSPECIFIED: 0,
  ACTIVE: 1,
  STOPPED: 2,
  EXPIRED: 3,
} as const;

export type SharingStatusValue = 'ACTIVE' | 'STOPPED' | 'EXPIRED';

export interface ActorContext {
  userId: string;
  roles: string[];
  requestId: string;
}

export interface ProtoTimestamp {
  seconds: number | string | { toNumber(): number };
  nanos?: number;
}

export function toProtoStatus(value: SharingStatusValue): number {
  return SharingStatusProto[value];
}

export function toProtoTimestamp(date: Date): { seconds: number; nanos: number } {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

export function fromProtoTimestamp(input: unknown, fieldName: string): Date {
  if (input === undefined || input === null) {
    invalid(`${fieldName} is required.`);
  }
  if (typeof input === 'string') {
    const parsed = new Date(input);
    if (!Number.isFinite(parsed.getTime())) invalid(`${fieldName} must be a valid timestamp.`);
    return parsed;
  }
  if (typeof input !== 'object') {
    invalid(`${fieldName} must be a valid timestamp.`);
  }
  const ts = input as ProtoTimestamp;
  let seconds: number;
  if (typeof ts.seconds === 'number') {
    seconds = ts.seconds;
  } else if (typeof ts.seconds === 'string') {
    seconds = Number(ts.seconds);
  } else if (ts.seconds && typeof ts.seconds.toNumber === 'function') {
    seconds = ts.seconds.toNumber();
  } else {
    invalid(`${fieldName} must be a valid timestamp.`);
  }
  const nanos = ts.nanos ?? 0;
  if (!Number.isFinite(seconds) || !Number.isFinite(nanos) || nanos < 0 || nanos >= 1_000_000_000) {
    invalid(`${fieldName} must be a valid timestamp.`);
  }
  const date = new Date(seconds * 1000 + Math.floor(nanos / 1_000_000));
  if (!Number.isFinite(date.getTime())) {
    invalid(`${fieldName} must be a valid timestamp.`);
  }
  return date;
}

export function invalid(message: string): never {
  throw new RpcException({ code: status.INVALID_ARGUMENT, message });
}

export function unauthenticated(message = 'Authentication is required.'): never {
  throw new RpcException({ code: status.UNAUTHENTICATED, message });
}

export function permissionDenied(message = 'You do not have permission to perform this action.'): never {
  throw new RpcException({ code: status.PERMISSION_DENIED, message });
}

export function notFound(message = 'Resource not found.'): never {
  throw new RpcException({ code: status.NOT_FOUND, message });
}

export function parseUuid(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value.trim())) {
    invalid(`${fieldName} must be a valid UUID.`);
  }
  return value.trim().toLowerCase();
}

export function parseCoordinates(latitude: unknown, longitude: unknown): { latitude: number; longitude: number } {
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    invalid('Latitude must be a finite number between -90 and 90.');
  }
  if (typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    invalid('Longitude must be a finite number between -180 and 180.');
  }
  return { latitude, longitude };
}

export function parsePinLabel(value: unknown): string {
  if (typeof value !== 'string') invalid('Pin label is required.');
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 120) {
    invalid('Pin label must be between 1 and 120 characters.');
  }
  return trimmed;
}

export function parseFutureExpiry(input: unknown, fieldName: string, maxSeconds: number, now = new Date()): Date {
  const expiresAt = fromProtoTimestamp(input, fieldName);
  const diffMs = expiresAt.getTime() - now.getTime();
  if (diffMs <= 0) {
    invalid(`${fieldName} must be in the future.`);
  }
  if (diffMs > maxSeconds * 1000) {
    invalid(`${fieldName} exceeds the maximum allowed duration of ${maxSeconds} seconds.`);
  }
  return expiresAt;
}

export function parsePageLimit(input: unknown): number {
  if (input === undefined || input === null || input === 0) return DEFAULT_PAGE_SIZE;
  if (typeof input !== 'number' || !Number.isInteger(input) || input < 1 || input > MAX_PAGE_SIZE) {
    invalid(`Page limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`);
  }
  return input;
}

export interface PinCursor {
  createdAt: Date;
  id: string;
}

export function encodePinCursor(cursor: PinCursor): string {
  return Buffer.from(JSON.stringify({ c: cursor.createdAt.toISOString(), id: cursor.id }), 'utf8').toString('base64url');
}

export function decodePinCursor(raw: unknown): PinCursor | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') invalid('Invalid pagination cursor.');
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { c?: unknown; id?: unknown };
    if (typeof parsed.c !== 'string' || typeof parsed.id !== 'string' || !UUID_PATTERN.test(parsed.id)) {
      invalid('Invalid pagination cursor.');
    }
    const createdAt = new Date(parsed.c);
    if (!Number.isFinite(createdAt.getTime())) invalid('Invalid pagination cursor.');
    return { createdAt, id: parsed.id.toLowerCase() };
  } catch (error) {
    if (error instanceof RpcException) throw error;
    invalid('Invalid pagination cursor.');
  }
}

function readMetadataValue(metadata: Metadata | undefined, key: string): string | undefined {
  if (!metadata) return undefined;
  const values = metadata.get(key);
  if (!values || values.length === 0) return undefined;
  const first = values[0];
  return typeof first === 'string' ? first : first.toString('utf8');
}

export function extractActorMetadata(metadata: Metadata | undefined): ActorContext {
  const actorId = readMetadataValue(metadata, 'x-actor-id');
  if (!actorId || !UUID_PATTERN.test(actorId.trim())) {
    unauthenticated('Missing or invalid actor identity metadata.');
  }
  const rolesRaw = readMetadataValue(metadata, 'x-actor-roles') ?? '';
  const roles = rolesRaw
    .split(',')
    .map(role => role.trim())
    .filter(Boolean);
  const requestIdRaw = readMetadataValue(metadata, 'x-request-id');
  const requestId = requestIdRaw && UUID_PATTERN.test(requestIdRaw.trim()) ? requestIdRaw.trim().toLowerCase() : randomUUID();
  return {
    userId: actorId.trim().toLowerCase(),
    roles,
    requestId,
  };
}

export function buildOutboundMetadata(actor: ActorContext): Metadata {
  const metadata = new Metadata();
  metadata.set('x-actor-id', actor.userId);
  metadata.set('x-actor-roles', actor.roles.join(','));
  metadata.set('x-request-id', actor.requestId);
  return metadata;
}
