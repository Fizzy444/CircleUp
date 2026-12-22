import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { redisUrl } from '../config';

export type CallRealtimeEventName =
  | 'call:incoming'
  | 'call:participant.joined'
  | 'call:participant.left'
  | 'call:ended'
  | 'call:cancelled';

export interface CallRealtimeEnvelope<TPayload> {
  version: 1;
  event: CallRealtimeEventName;
  eventId: string;
  occurredAt: string;
  requestId: string;
  payload: TPayload;
}

export interface CallsEventsPort {
  publishGroupEvent<TPayload extends Record<string, unknown>>(
    groupId: string,
    event: CallRealtimeEventName,
    payload: TPayload,
    requestId: string,
  ): Promise<void>;
  publishUserEvent<TPayload extends Record<string, unknown>>(
    userId: string,
    event: CallRealtimeEventName,
    payload: TPayload,
    requestId: string,
  ): Promise<void>;
}

export function groupChannel(groupId: string): string {
  return `circleup:rt:group:${groupId}`;
}

export function userChannel(userId: string): string {
  return `circleup:rt:user:${userId}`;
}

@Injectable()
export class CallsEventsService implements CallsEventsPort, OnModuleDestroy {
  private readonly logger = new Logger(CallsEventsService.name);
  private readonly redis: Redis;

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

  private async publish<TPayload extends Record<string, unknown>>(
    channel: string,
    event: CallRealtimeEventName,
    payload: TPayload,
    requestId: string,
  ): Promise<void> {
    const envelope: CallRealtimeEnvelope<TPayload> = {
      version: 1,
      event,
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      requestId,
      payload,
    };
    const ready = await this.ensureConnected();
    if (!ready) {
      // Never log LiveKit tokens or PII — only event metadata.
      this.logger.warn(JSON.stringify({ msg: 'redis_publish_skipped', channel, event, eventId: envelope.eventId, requestId }));
      return;
    }
    try {
      await this.redis.publish(channel, JSON.stringify(envelope));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(
        JSON.stringify({ msg: 'redis_publish_failed', channel, event, eventId: envelope.eventId, requestId, error: message }),
      );
    }
  }

  async publishGroupEvent<TPayload extends Record<string, unknown>>(
    groupId: string,
    event: CallRealtimeEventName,
    payload: TPayload,
    requestId: string,
  ): Promise<void> {
    await this.publish(groupChannel(groupId), event, payload, requestId);
  }

  async publishUserEvent<TPayload extends Record<string, unknown>>(
    userId: string,
    event: CallRealtimeEventName,
    payload: TPayload,
    requestId: string,
  ): Promise<void> {
    await this.publish(userChannel(userId), event, payload, requestId);
  }
}
