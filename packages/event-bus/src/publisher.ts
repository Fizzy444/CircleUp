import { Queue, type ConnectionOptions, type JobsOptions } from 'bullmq';
import {
  EVENT_BUS_DEFAULT_PREFIX,
  EVENT_BUS_DEFAULT_RETRY,
  EVENT_ROUTING_TABLE,
  assertDomainEvent,
  getEventQueueName,
  type DomainEvent,
  type DomainEventName,
  type DomainEventOf,
  type EventPublisher,
  type PublishOptions,
  type PublishResult,
  type ServiceName,
} from '@circleup/common';

export interface EventQueueLike {
  add(name: string, data: unknown, opts?: JobsOptions): Promise<unknown>;
  close(): Promise<void>;
}

export interface BullMqEventPublisherOptions {
  connection: ConnectionOptions;
  prefix?: string;
  defaultAttempts?: number;
  defaultBackoffDelayMs?: number;
  removeOnCompleteCount?: number;
  removeOnFailCount?: number;
  queueFactory?: (queueName: string, connection: ConnectionOptions) => EventQueueLike;
}

const DEFAULT_REMOVE_ON_COMPLETE = 1000;
const DEFAULT_REMOVE_ON_FAIL = 5000;

/**
 * Fan-out BullMQ event publisher.
 * Each DomainEvent is validated and enqueued onto every target consumer service's
 * durable queue (defaulting to EVENT_ROUTING_TABLE[event.name]).
 * Job IDs use `event.eventId` (UUID without colons) so duplicate publishes to the
 * same consumer queue are deduplicated by BullMQ.
 */
export class BullMqEventPublisher implements EventPublisher {
  private readonly queues = new Map<string, EventQueueLike>();
  private readonly prefix: string;
  private readonly defaultAttempts: number;
  private readonly defaultBackoffDelayMs: number;
  private readonly removeOnCompleteCount: number;
  private readonly removeOnFailCount: number;
  private readonly queueFactory: (queueName: string, connection: ConnectionOptions) => EventQueueLike;

  constructor(private readonly options: BullMqEventPublisherOptions) {
    this.prefix = options.prefix ?? EVENT_BUS_DEFAULT_PREFIX;
    this.defaultAttempts = options.defaultAttempts ?? EVENT_BUS_DEFAULT_RETRY.attempts;
    this.defaultBackoffDelayMs = options.defaultBackoffDelayMs ?? EVENT_BUS_DEFAULT_RETRY.backoffDelayMs;
    this.removeOnCompleteCount = options.removeOnCompleteCount ?? DEFAULT_REMOVE_ON_COMPLETE;
    this.removeOnFailCount = options.removeOnFailCount ?? DEFAULT_REMOVE_ON_FAIL;
    this.queueFactory =
      options.queueFactory ??
      ((queueName, connection) =>
        new Queue(queueName, {
          connection,
          defaultJobOptions: {
            removeOnComplete: { count: this.removeOnCompleteCount },
            removeOnFail: { count: this.removeOnFailCount },
          },
        }));
  }

  private getQueue(queueName: string): EventQueueLike {
    let queue = this.queues.get(queueName);
    if (!queue) {
      queue = this.queueFactory(queueName, this.options.connection);
      this.queues.set(queueName, queue);
    }
    return queue;
  }

  private resolveTargets(eventName: DomainEventName, override?: readonly ServiceName[]): ServiceName[] {
    const source = override && override.length > 0 ? override : EVENT_ROUTING_TABLE[eventName];
    return [...new Set(source)];
  }

  async publish<K extends DomainEventName>(
    event: DomainEventOf<K>,
    options: PublishOptions = {},
  ): Promise<PublishResult> {
    assertDomainEvent(event);
    const targets = this.resolveTargets(event.name, options.targets);
    const attempts = options.attempts ?? this.defaultAttempts;
    const backoffDelayMs = options.backoffDelayMs ?? this.defaultBackoffDelayMs;
    const queueNames: string[] = [];

    const jobOptions: JobsOptions = {
      jobId: event.eventId,
      attempts,
      backoff: { type: 'exponential', delay: backoffDelayMs },
      ...(options.delayMs !== undefined && options.delayMs > 0 ? { delay: options.delayMs } : {}),
      removeOnComplete: { count: this.removeOnCompleteCount },
      removeOnFail: { count: this.removeOnFailCount },
    };

    await Promise.all(
      targets.map(async service => {
        const queueName = getEventQueueName(service, this.prefix);
        queueNames.push(queueName);
        await this.getQueue(queueName).add(event.name, event, jobOptions);
      }),
    );

    return {
      eventId: event.eventId,
      eventName: event.name,
      queues: queueNames,
    };
  }

  async publishBatch(events: readonly DomainEvent[], options: PublishOptions = {}): Promise<PublishResult[]> {
    const results: PublishResult[] = [];
    for (const event of events) {
      results.push(await this.publish(event, options));
    }
    return results;
  }

  async close(): Promise<void> {
    const entries = [...this.queues.values()];
    this.queues.clear();
    await Promise.all(entries.map(queue => queue.close()));
  }
}

export class InMemoryEventPublisher implements EventPublisher {
  public readonly published: Array<{ event: DomainEvent; targets: ServiceName[]; queues: string[] }> = [];

  constructor(private readonly prefix = EVENT_BUS_DEFAULT_PREFIX) {}

  async publish<K extends DomainEventName>(
    event: DomainEventOf<K>,
    options: PublishOptions = {},
  ): Promise<PublishResult> {
    assertDomainEvent(event);
    const targets = [...new Set(options.targets && options.targets.length > 0 ? options.targets : EVENT_ROUTING_TABLE[event.name])];
    const queues = targets.map(service => getEventQueueName(service, this.prefix));
    this.published.push({ event: event as DomainEvent, targets, queues });
    return {
      eventId: event.eventId,
      eventName: event.name,
      queues,
    };
  }

  async publishBatch(events: readonly DomainEvent[], options: PublishOptions = {}): Promise<PublishResult[]> {
    const results: PublishResult[] = [];
    for (const event of events) {
      results.push(await this.publish(event, options));
    }
    return results;
  }

  clear(): void {
    this.published.length = 0;
  }

  async close(): Promise<void> {
    // Nothing to release.
  }
}

export class NoopEventPublisher implements EventPublisher {
  constructor(private readonly prefix = EVENT_BUS_DEFAULT_PREFIX) {}

  async publish<K extends DomainEventName>(
    event: DomainEventOf<K>,
    options: PublishOptions = {},
  ): Promise<PublishResult> {
    assertDomainEvent(event);
    const targets = [...new Set(options.targets && options.targets.length > 0 ? options.targets : EVENT_ROUTING_TABLE[event.name])];
    return {
      eventId: event.eventId,
      eventName: event.name,
      queues: targets.map(service => getEventQueueName(service, this.prefix)),
    };
  }

  async publishBatch(events: readonly DomainEvent[], options: PublishOptions = {}): Promise<PublishResult[]> {
    const results: PublishResult[] = [];
    for (const event of events) {
      results.push(await this.publish(event, options));
    }
    return results;
  }

  async close(): Promise<void> {
    // Nothing to release.
  }
}
