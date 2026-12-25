import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { redisUrl, updateThrottleMs } from '../config';

export type LocationRealtimeEventName =
  | 'location:session.started'
  | 'location:updated'
  | 'location:session.stopped'
  | 'location:session.expired'
  | 'location:pin.created'
  | 'location:pin.deleted'
  | 'location:pin.expired';

export interface RealtimeEnvelope<TPayload> {
  version: 1;
  event: LocationRealtimeEventName;
  eventId: string;
  occurredAt: string;
  requestId: string;
  payload: TPayload;
}

export interface LocationEventsPort {
  publishGroupEvent<TPayload extends Record<string, unknown>>(
    groupId: string,
    event: LocationRealtimeEventName,
    payload: TPayload,
    requestId: string,
  ): Promise<void>;
  acquireUpdateSlot(sessionId: string): Promise<boolean>;
  clearThrottle(sessionId: string): Promise<void>;
}

export function groupChannel(groupId: string): string {
  return `circleup:rt:group:${groupId}`;
}

export function throttleKey(sessionId: string): string {
  return `circleup:loc:throttle:${sessionId}`;
}

@Injectable()
export class LocationEventsService implements LocationEventsPort, OnModuleDestroy {
  private readonly logger = new Logger(LocationEventsService.name);
  private readonly redis: Redis;
  private readonly localThrottle = new Map<string, number>();

  constructor() {
    this.redis = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
    });
    this.redis.on('error', err => {
      this.logger.warn(`Redis connection warning: ${err.message}`);
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.localThrottle.clear();
    if (this.redis.status !== 'end') {
      await this.redis.quit().catch(() => {
        this.redis.disconnect();
      });
    }
  }

  private async ensureConnected(): Promise<boolean> {
    if (this.redis.status === 'ready') return true;
    try {
      if (this.redis.status === 'wait') {
        await this.redis.connect();
      }
      return (this.redis.status as string) === 'ready';
    } catch {
      return false;
    }
  }

  async publishGroupEvent<TPayload extends Record<string, unknown>>(
    groupId: string,
    event: LocationRealtimeEventName,
    payload: TPayload,
    requestId: string,
  ): Promise<void> {
    const envelope: RealtimeEnvelope<TPayload> = {
      version: 1,
      event,
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      requestId,
      payload,
    };
    const ready = await this.ensureConnected();
    if (!ready) {
      // Never log coordinates or PII — only event metadata.
      this.logger.warn(JSON.stringify({ msg: 'redis_publish_skipped', event, eventId: envelope.eventId, groupId, requestId }));
      return;
    }
    try {
      await this.redis.publish(groupChannel(groupId), JSON.stringify(envelope));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(JSON.stringify({ msg: 'redis_publish_failed', event, eventId: envelope.eventId, groupId, requestId, error: message }));
    }
  }

  async acquireUpdateSlot(sessionId: string): Promise<boolean> {
    const ready = await this.ensureConnected();
    if (ready) {
      try {
        const result = await this.redis.set(throttleKey(sessionId), '1', 'PX', updateThrottleMs, 'NX');
        return result === 'OK';
      } catch {
        // Fall through to local in-memory guard if Redis fails transiently.
      }
    }
    const now = Date.now();
    const last = this.localThrottle.get(sessionId) ?? 0;
    if (now - last < updateThrottleMs) {
      return false;
    }
    this.localThrottle.set(sessionId, now);
    return true;
  }

  async clearThrottle(sessionId: string): Promise<void> {
    this.localThrottle.delete(sessionId);
    const ready = await this.ensureConnected();
    if (!ready) return;
    await this.redis.del(throttleKey(sessionId)).catch(() => undefined);
  }
}
