import type { DeduplicationClaim, EventDeduplicationStore, ServiceName, UUID } from '@circleup/common';

export interface RedisKeyValueClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number, condition: 'NX'): Promise<'OK' | null>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number): Promise<'OK' | string>;
  del(key: string): Promise<number>;
}

const STATE_IN_PROGRESS = 'in_progress';
const STATE_DONE = 'done';

export interface DeduplicationOptions {
  prefix?: string;
  completedTtlSeconds?: number;
  inProgressLeaseSeconds?: number;
}

const DEFAULT_COMPLETED_TTL_SECONDS = 24 * 60 * 60;
const DEFAULT_IN_PROGRESS_LEASE_SECONDS = 60;
const DEFAULT_DEDUP_PREFIX = 'circleup:events:dedup';

function buildKey(prefix: string, consumer: ServiceName, eventId: UUID): string {
  return `${prefix}:${consumer}:${eventId.toLowerCase()}`;
}

/**
 * Two-phase Redis deduplication store keyed by consumer service + eventId.
 * - `claim()` uses SET NX EX with a short lease so a crashed worker does not permanently block retries.
 * - `complete()` promotes the key to DONE with a longer TTL so redeliveries are skipped.
 * - `release()` deletes the in-progress lock on failure so BullMQ retries execute cleanly.
 */
export class RedisEventDeduplicationStore implements EventDeduplicationStore {
  private readonly prefix: string;
  private readonly completedTtlSeconds: number;
  private readonly inProgressLeaseSeconds: number;

  constructor(
    private readonly getClient: () => Promise<RedisKeyValueClient>,
    options: DeduplicationOptions = {},
  ) {
    this.prefix = options.prefix ?? DEFAULT_DEDUP_PREFIX;
    this.completedTtlSeconds = options.completedTtlSeconds ?? DEFAULT_COMPLETED_TTL_SECONDS;
    this.inProgressLeaseSeconds = options.inProgressLeaseSeconds ?? DEFAULT_IN_PROGRESS_LEASE_SECONDS;
  }

  async claim(consumer: ServiceName, eventId: UUID): Promise<DeduplicationClaim> {
    const client = await this.getClient();
    const key = buildKey(this.prefix, consumer, eventId);
    const acquired = await client.set(key, STATE_IN_PROGRESS, 'EX', this.inProgressLeaseSeconds, 'NX');
    if (acquired === 'OK') {
      return 'claimed';
    }
    const existing = await client.get(key);
    return existing === STATE_DONE ? 'duplicate' : 'in_progress';
  }

  async complete(consumer: ServiceName, eventId: UUID): Promise<void> {
    const client = await this.getClient();
    const key = buildKey(this.prefix, consumer, eventId);
    await client.set(key, STATE_DONE, 'EX', this.completedTtlSeconds);
  }

  async release(consumer: ServiceName, eventId: UUID): Promise<void> {
    const client = await this.getClient();
    const key = buildKey(this.prefix, consumer, eventId);
    await client.del(key);
  }
}

interface MemoryEntry {
  state: typeof STATE_IN_PROGRESS | typeof STATE_DONE;
  expiresAt: number;
}

export class InMemoryEventDeduplicationStore implements EventDeduplicationStore {
  private readonly entries = new Map<string, MemoryEntry>();
  private readonly prefix: string;
  private readonly completedTtlSeconds: number;
  private readonly inProgressLeaseSeconds: number;

  constructor(options: DeduplicationOptions = {}) {
    this.prefix = options.prefix ?? DEFAULT_DEDUP_PREFIX;
    this.completedTtlSeconds = options.completedTtlSeconds ?? DEFAULT_COMPLETED_TTL_SECONDS;
    this.inProgressLeaseSeconds = options.inProgressLeaseSeconds ?? DEFAULT_IN_PROGRESS_LEASE_SECONDS;
  }

  async claim(consumer: ServiceName, eventId: UUID): Promise<DeduplicationClaim> {
    const key = buildKey(this.prefix, consumer, eventId);
    const now = Date.now();
    const existing = this.entries.get(key);
    if (existing && existing.expiresAt > now) {
      return existing.state === STATE_IN_PROGRESS ? 'in_progress' : 'duplicate';
    }
    this.entries.set(key, {
      state: STATE_IN_PROGRESS,
      expiresAt: now + this.inProgressLeaseSeconds * 1000,
    });
    return 'claimed';
  }

  async complete(consumer: ServiceName, eventId: UUID): Promise<void> {
    const key = buildKey(this.prefix, consumer, eventId);
    this.entries.set(key, {
      state: STATE_DONE,
      expiresAt: Date.now() + this.completedTtlSeconds * 1000,
    });
  }

  async release(consumer: ServiceName, eventId: UUID): Promise<void> {
    const key = buildKey(this.prefix, consumer, eventId);
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}
