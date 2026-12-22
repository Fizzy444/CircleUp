import { Metadata } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import {
  ActorContext,
  DEFAULT_PAGE_SIZE,
  GrpcAppError,
  isUuid,
  MAX_PAGE_SIZE,
  requireActorContext,
} from '@circleup/common';

export const CORE_GRPC = 'CORE_GRPC';
export const NOTIFICATIONS_GRPC = 'NOTIFICATIONS_GRPC';

export const CallTypeProto = {
  UNSPECIFIED: 0,
  AUDIO: 1,
  VIDEO: 2,
} as const;

export const CallStatusProto = {
  UNSPECIFIED: 0,
  PENDING: 1,
  ACTIVE: 2,
  ENDED: 3,
  CANCELLED: 4,
} as const;

export type CallTypeValue = 'AUDIO' | 'VIDEO';
export type CallStatusValue = 'PENDING' | 'ACTIVE' | 'ENDED' | 'CANCELLED';

export type { ActorContext };

export function toRpcException(error: GrpcAppError): RpcException {
  return new RpcException(error.toRpcPayload());
}

export function throwRpc(error: GrpcAppError): never {
  throw toRpcException(error);
}

export function requireActor(metadata: Metadata | undefined): ActorContext {
  try {
    return requireActorContext(metadata ?? new Metadata());
  } catch (error) {
    if (error instanceof GrpcAppError) throwRpc(error);
    throwRpc(GrpcAppError.unauthenticated());
  }
}

export function parseUuid(value: unknown, fieldName: string, requestId?: string): string {
  if (typeof value !== 'string' || !isUuid(value.trim())) {
    throwRpc(GrpcAppError.invalidArgument(`${fieldName} must be a valid UUID.`, requestId));
  }
  return value.trim().toLowerCase();
}

export function parseOptionalUuid(value: unknown, fieldName: string, requestId?: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return parseUuid(value, fieldName, requestId);
}

export function fromProtoCallType(value: unknown, requestId?: string): CallTypeValue {
  if (value === CallTypeProto.AUDIO || value === 'CALL_TYPE_AUDIO' || value === 'AUDIO') return 'AUDIO';
  if (value === CallTypeProto.VIDEO || value === 'CALL_TYPE_VIDEO' || value === 'VIDEO') return 'VIDEO';
  throwRpc(GrpcAppError.invalidArgument('Call type must be AUDIO or VIDEO.', requestId));
}

export function toProtoCallType(value: CallTypeValue): number {
  return CallTypeProto[value];
}

export function fromProtoCallStatus(value: unknown, requestId?: string): CallStatusValue | undefined {
  if (value === undefined || value === null || value === 0 || value === CallStatusProto.UNSPECIFIED || value === '') {
    return undefined;
  }
  if (value === CallStatusProto.PENDING || value === 'CALL_STATUS_PENDING' || value === 'PENDING') return 'PENDING';
  if (value === CallStatusProto.ACTIVE || value === 'CALL_STATUS_ACTIVE' || value === 'ACTIVE') return 'ACTIVE';
  if (value === CallStatusProto.ENDED || value === 'CALL_STATUS_ENDED' || value === 'ENDED') return 'ENDED';
  if (value === CallStatusProto.CANCELLED || value === 'CALL_STATUS_CANCELLED' || value === 'CANCELLED') {
    return 'CANCELLED';
  }
  throwRpc(GrpcAppError.invalidArgument('Invalid call status filter.', requestId));
}

export function toProtoCallStatus(value: CallStatusValue): number {
  return CallStatusProto[value];
}

export function toProtoTimestamp(date: Date): { seconds: number; nanos: number } {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

export function parsePageLimit(input: unknown, requestId?: string): number {
  if (input === undefined || input === null || input === 0) return DEFAULT_PAGE_SIZE;
  if (typeof input !== 'number' || !Number.isInteger(input) || input < 1 || input > MAX_PAGE_SIZE) {
    throwRpc(GrpcAppError.invalidArgument(`Page limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`, requestId));
  }
  return input;
}

export interface CallCursor {
  createdAt: Date;
  id: string;
}

export function encodeCallCursor(cursor: CallCursor): string {
  return Buffer.from(JSON.stringify({ c: cursor.createdAt.toISOString(), id: cursor.id }), 'utf8').toString('base64url');
}

export function decodeCallCursor(raw: unknown, requestId?: string): CallCursor | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') throwRpc(GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId));
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { c?: unknown; id?: unknown };
    if (typeof parsed.c !== 'string' || typeof parsed.id !== 'string' || !isUuid(parsed.id)) {
      throwRpc(GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId));
    }
    const createdAt = new Date(parsed.c);
    if (!Number.isFinite(createdAt.getTime())) {
      throwRpc(GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId));
    }
    return { createdAt, id: parsed.id.toLowerCase() };
  } catch (error) {
    if (error instanceof RpcException) throw error;
    throwRpc(GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId));
  }
}

export function buildRoomId(groupId: string, callId: string): string {
  return `grp-${groupId.slice(0, 8)}-call-${callId}`;
}

export function extractRawBody(input: unknown, requestId?: string): Buffer {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) return Buffer.from(input);
  if (typeof input === 'string') return Buffer.from(input, 'utf8');
  throwRpc(GrpcAppError.invalidArgument('Webhook rawBody is required.', requestId));
}
