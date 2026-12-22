import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { getEventBusConfig, type EventBusConfig } from '@circleup/config';
import {
  getEventsForConsumer,
  type DomainEvent,
  type DomainEventName,
  type EventHandler,
} from '@circleup/common';
import { BullMqEventConsumer, toBullMqConnection } from '@circleup/event-bus';

/**
 * Owns the `notifications` BullMQ event consumer lifecycle.
 * Subscribes to every DomainEvent routed to `notifications` in EVENT_ROUTING_TABLE
 * and exposes `registerHandler()` so inbox, template, preference, and push modules
 * (CU-076 / CU-077 / CU-138) can attach domain handlers without re-wiring queues.
 */
@Injectable()
export class NotificationEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationEventsConsumer.name);
  private readonly handlers = new Map<DomainEventName, EventHandler[]>();
  private readonly config: EventBusConfig;
  private consumer?: BullMqEventConsumer;

  constructor() {
    this.config = getEventBusConfig();
  }

  registerHandler<K extends DomainEventName>(eventName: K, handler: EventHandler<K>): void {
    const existing = this.handlers.get(eventName) ?? [];
    existing.push(handler as EventHandler);
    this.handlers.set(eventName, existing);
  }

  getSubscribedEvents(): DomainEventName[] {
    return getEventsForConsumer('notifications');
  }

  async dispatch(event: DomainEvent): Promise<void> {
    const registered = this.handlers.get(event.name) ?? [];
    if (registered.length === 0) {
      this.logger.debug(
        JSON.stringify({
          msg: 'notification_event_no_handler',
          eventName: event.name,
          eventId: event.eventId,
          requestId: event.requestId,
        }),
      );
      return;
    }

    for (const handler of registered) {
      await handler(event);
    }
  }

  onModuleInit(): void {
    if (!this.config.enabled) {
      this.logger.log('Event bus disabled (set EVENT_BUS_ENABLED=true to consume domain events from Redis/BullMQ).');
      return;
    }

    const consumer = new BullMqEventConsumer({
      consumer: 'notifications',
      connection: toBullMqConnection(this.config.redis),
      prefix: this.config.prefix,
      concurrency: this.config.concurrency,
      deduplicationTtlSeconds: this.config.deduplicationTtlSeconds,
      inProgressLeaseSeconds: this.config.inProgressLeaseSeconds,
      logger: {
        info: message => this.logger.log(message),
        warn: message => this.logger.warn(message),
        error: message => this.logger.error(message),
      },
    });

    for (const eventName of this.getSubscribedEvents()) {
      consumer.on(eventName, async event => {
        await this.dispatch(event as DomainEvent);
      });
    }

    consumer.start();
    this.consumer = consumer;
    this.logger.log(
      `Notification event consumer started (queue=${consumer.getQueueName()}, events=${this.getSubscribedEvents().join(',')}).`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.consumer) {
      const active = this.consumer;
      this.consumer = undefined;
      await active.close();
    }
  }
}
