import type { UUID } from './identifiers';
import { isUuid } from './metadata';

export interface EventPayloads {
  'user.created': { userId: UUID };
  'group.member.joined': { groupId: UUID; userId: UUID };
  'group.member.removed': { groupId: UUID; userId: UUID };
  'group.deleted': { groupId: UUID };
  'rules.updated': { ruleId: UUID; versionId: UUID };
  'call.started': { callId: UUID; groupId: UUID };
  'call.ended': { callId: UUID; groupId: UUID };
  'media.upload.completed': { assetId: UUID; groupId: UUID; uploaderId: UUID };
  'event.created': { eventId: UUID; groupId: UUID };
  'event.cancelled': { eventId: UUID; groupId: UUID };
  'notification.requested': { userId: UUID; templateKey: string; deduplicationKey: string };
}

export type DomainEventName = keyof EventPayloads;

export type EventPayload<K extends DomainEventName> = EventPayloads[K];

export type DomainEventOf<K extends DomainEventName> = {
  name: K;
  version: 1;
  eventId: UUID;
  occurredAt: string;
  requestId: UUID;
  payload: EventPayloads[K];
};

export type DomainEvent = {
  [K in keyof EventPayloads]: {
    name: K;
    version: 1;
    eventId: UUID;
    occurredAt: string;
    requestId: UUID;
    payload: EventPayloads[K];
  };
}[keyof EventPayloads];

export const EVENT_VERSION = 1 as const;

export const EVENT_NAMES = [
  'user.created',
  'group.member.joined',
  'group.member.removed',
  'group.deleted',
  'rules.updated',
  'call.started',
  'call.ended',
  'media.upload.completed',
  'event.created',
  'event.cancelled',
  'notification.requested',
] as const satisfies readonly DomainEventName[];

const EVENT_NAME_SET = new Set<string>(EVENT_NAMES);

export const SERVICE_NAMES = [
  'core',
  'notifications',
  'location',
  'calls',
  'expenses',
  'media',
  'events',
  'gateway',
] as const;

export type ServiceName = (typeof SERVICE_NAMES)[number];

const SERVICE_NAME_SET = new Set<string>(SERVICE_NAMES);

/**
 * Canonical fan-out routing table matching docs/event-contracts.md.
 * Each consumer service gets its own durable BullMQ queue so retries,
 * deduplication, and dead-letter queues stay isolated per service.
 */
export const EVENT_ROUTING_TABLE: Readonly<Record<DomainEventName, readonly ServiceName[]>> = {
  'user.created': ['notifications'],
  'group.member.joined': ['notifications', 'location'],
  'group.member.removed': ['notifications', 'location', 'calls'],
  'group.deleted': ['location', 'calls', 'expenses', 'media', 'events'],
  'rules.updated': ['gateway', 'notifications', 'location', 'calls', 'expenses', 'media', 'events'],
  'call.started': ['notifications'],
  'call.ended': ['notifications'],
  'media.upload.completed': ['notifications'],
  'event.created': ['notifications'],
  'event.cancelled': ['notifications', 'calls'],
  'notification.requested': ['notifications'],
};

export const EVENT_BUS_DEFAULT_PREFIX = 'circleup-events';

export const EVENT_BUS_DEFAULT_RETRY = {
  attempts: 5,
  backoffDelayMs: 1000,
} as const;

export const MAX_TEMPLATE_KEY_LENGTH = 128;
export const MAX_DEDUPLICATION_KEY_LENGTH = 256;

const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const SAFE_PREFIX_PATTERN = /^[a-zA-Z0-9._-]+$/;

export function isDomainEventName(value: unknown): value is DomainEventName {
  return typeof value === 'string' && EVENT_NAME_SET.has(value);
}

export function isServiceName(value: unknown): value is ServiceName {
  return typeof value === 'string' && SERVICE_NAME_SET.has(value);
}

export function getEventQueueName(service: ServiceName, prefix = EVENT_BUS_DEFAULT_PREFIX): string {
  const normalizedPrefix = prefix.trim() || EVENT_BUS_DEFAULT_PREFIX;
  if (!SAFE_PREFIX_PATTERN.test(normalizedPrefix)) {
    throw new Error(`Invalid event queue prefix: ${prefix}`);
  }
  return `${normalizedPrefix}.${service}`;
}

export function getDeadLetterQueueName(service: ServiceName, prefix = EVENT_BUS_DEFAULT_PREFIX): string {
  return `${getEventQueueName(service, prefix)}.dlq`;
}

export function getEventsForConsumer(service: ServiceName): DomainEventName[] {
  return EVENT_NAMES.filter(name => EVENT_ROUTING_TABLE[name].includes(service));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;
}

function isValidIsoUtc(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_UTC_PATTERN.test(value)) {
    return false;
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp);
}

export function validateEventPayload<K extends DomainEventName>(
  name: K,
  payload: unknown,
): string | null {
  if (!isPlainRecord(payload)) {
    return `Payload for ${name} must be an object.`;
  }

  switch (name) {
    case 'user.created':
      return isUuid(payload.userId) ? null : 'userId must be a valid UUID.';
    case 'group.member.joined':
    case 'group.member.removed':
      if (!isUuid(payload.groupId)) return 'groupId must be a valid UUID.';
      if (!isUuid(payload.userId)) return 'userId must be a valid UUID.';
      return null;
    case 'group.deleted':
      return isUuid(payload.groupId) ? null : 'groupId must be a valid UUID.';
    case 'rules.updated':
      if (!isUuid(payload.ruleId)) return 'ruleId must be a valid UUID.';
      if (!isUuid(payload.versionId)) return 'versionId must be a valid UUID.';
      return null;
    case 'call.started':
    case 'call.ended':
      if (!isUuid(payload.callId)) return 'callId must be a valid UUID.';
      if (!isUuid(payload.groupId)) return 'groupId must be a valid UUID.';
      return null;
    case 'media.upload.completed':
      if (!isUuid(payload.assetId)) return 'assetId must be a valid UUID.';
      if (!isUuid(payload.groupId)) return 'groupId must be a valid UUID.';
      if (!isUuid(payload.uploaderId)) return 'uploaderId must be a valid UUID.';
      return null;
    case 'event.created':
    case 'event.cancelled':
      if (!isUuid(payload.eventId)) return 'eventId must be a valid UUID.';
      if (!isUuid(payload.groupId)) return 'groupId must be a valid UUID.';
      return null;
    case 'notification.requested':
      if (!isUuid(payload.userId)) return 'userId must be a valid UUID.';
      if (!isNonEmptyString(payload.templateKey, MAX_TEMPLATE_KEY_LENGTH)) {
        return `templateKey must be a non-empty string up to ${MAX_TEMPLATE_KEY_LENGTH} characters.`;
      }
      if (!isNonEmptyString(payload.deduplicationKey, MAX_DEDUPLICATION_KEY_LENGTH)) {
        return `deduplicationKey must be a non-empty string up to ${MAX_DEDUPLICATION_KEY_LENGTH} characters.`;
      }
      return null;
    default:
      return `Unsupported event name: ${String(name)}.`;
  }
}

export function validateDomainEvent(value: unknown): string | null {
  if (!isPlainRecord(value)) {
    return 'Domain event must be an object.';
  }
  if (!isDomainEventName(value.name)) {
    return `Unknown domain event name: ${String(value.name)}.`;
  }
  if (value.version !== EVENT_VERSION) {
    return `Unsupported domain event version: ${String(value.version)}.`;
  }
  if (!isUuid(value.eventId)) {
    return 'eventId must be a valid UUID.';
  }
  if (!isUuid(value.requestId)) {
    return 'requestId must be a valid UUID.';
  }
  if (!isValidIsoUtc(value.occurredAt)) {
    return 'occurredAt must be a valid UTC ISO-8601 timestamp.';
  }
  return validateEventPayload(value.name, value.payload);
}

export function isDomainEvent(value: unknown): value is DomainEvent {
  return validateDomainEvent(value) === null;
}

export function assertDomainEvent(value: unknown): DomainEvent {
  const error = validateDomainEvent(value);
  if (error !== null) {
    throw new Error(`Invalid domain event: ${error}`);
  }
  return value as DomainEvent;
}

function generateUuid(): UUID {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof cryptoApi?.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  throw new Error('UUID generation requires explicit eventId/requestId in this runtime.');
}

function normalizePayload<K extends DomainEventName>(
  name: K,
  payload: EventPayloads[K],
): EventPayloads[K] {
  const record = { ...(payload as Record<string, unknown>) };
  for (const [key, val] of Object.entries(record)) {
    if (typeof val === 'string' && isUuid(val)) {
      record[key] = val.toLowerCase();
    } else if (key === 'templateKey' || key === 'deduplicationKey') {
      if (typeof val === 'string') {
        record[key] = val.trim();
      }
    }
  }
  return record as EventPayloads[K];
}

export interface CreateDomainEventOptions {
  eventId?: UUID;
  requestId?: UUID;
  occurredAt?: string | Date;
}

export function createDomainEvent<K extends DomainEventName>(
  name: K,
  payload: EventPayloads[K],
  options: CreateDomainEventOptions = {},
): DomainEventOf<K> {
  const occurredAt =
    options.occurredAt instanceof Date
      ? options.occurredAt.toISOString()
      : options.occurredAt ?? new Date().toISOString();
  const event: DomainEventOf<K> = {
    name,
    version: EVENT_VERSION,
    eventId: (options.eventId ?? generateUuid()).toLowerCase(),
    occurredAt,
    requestId: (options.requestId ?? generateUuid()).toLowerCase(),
    payload: normalizePayload(name, payload),
  };
  assertDomainEvent(event);
  return event;
}

export interface PublishOptions {
  targets?: readonly ServiceName[];
  delayMs?: number;
  attempts?: number;
  backoffDelayMs?: number;
}

export interface PublishResult {
  eventId: UUID;
  eventName: DomainEventName;
  queues: string[];
}

export interface EventPublisher {
  publish<K extends DomainEventName>(event: DomainEventOf<K>, options?: PublishOptions): Promise<PublishResult>;
  publishBatch(events: readonly DomainEvent[], options?: PublishOptions): Promise<PublishResult[]>;
  close(): Promise<void>;
}

export type EventHandler<K extends DomainEventName = DomainEventName> = (
  event: DomainEventOf<K>,
) => Promise<void> | void;

export type DeduplicationClaim = 'claimed' | 'duplicate' | 'in_progress';

export interface EventDeduplicationStore {
  claim(consumer: ServiceName, eventId: UUID): Promise<DeduplicationClaim>;
  complete(consumer: ServiceName, eventId: UUID): Promise<void>;
  release(consumer: ServiceName, eventId: UUID): Promise<void>;
}

export interface DeadLetterRecord {
  consumer: ServiceName;
  sourceQueue: string;
  jobId?: string;
  eventId?: string;
  eventName?: string;
  requestId?: string;
  attemptsMade: number;
  failedAt: string;
  reason: string;
  payload: unknown;
}
