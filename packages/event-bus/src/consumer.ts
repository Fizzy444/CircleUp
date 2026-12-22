import { Queue, UnrecoverableError, Worker, type ConnectionOptions, type Job } from 'bullmq';
import {
  EVENT_BUS_DEFAULT_PREFIX,
  getDeadLetterQueueName,
  getEventQueueName,
  isDomainEvent,
  validateDomainEvent,
  type DeadLetterRecord,
  type DomainEvent,
  type DomainEventName,
  type DomainEventOf,
  type EventDeduplicationStore,
  type EventHandler,
  type ServiceName,
} from '@circleup/common';
import { InMemoryEventDeduplicationStore, RedisEventDeduplicationStore, type RedisKeyValueClient } from './deduplication';
import type { EventQueueLike } from './publisher';

export interface EventConsumerLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface EventJobLike {
  id?: string;
  name: string;
  data: unknown;
  attemptsMade: number;
  opts: {
    attempts?: number;
  };
}

export interface EventWorkerLike {
  on(event: 'error', listener: (error: Error) => void): unknown;
  close(): Promise<void>;
}

export interface BullMqEventConsumerOptions {
  consumer: ServiceName;
  connection: ConnectionOptions;
  prefix?: string;
  concurrency?: number;
  deduplicationTtlSeconds?: number;
  inProgressLeaseSeconds?: number;
  deduplicationStore?: EventDeduplicationStore;
  logger?: EventConsumerLogger;
  dlqQueueFactory?: (queueName: string, connection: ConnectionOptions) => EventQueueLike;
  workerFactory?: (
    queueName: string,
    processor: (job: EventJobLike) => Promise<void>,
    connection: ConnectionOptions,
    concurrency: number,
  ) => EventWorkerLike;
  redisClientFactory?: () => Promise<RedisKeyValueClient>;
}

const MAX_ERROR_MESSAGE_LENGTH = 512;

export class NonRetryableEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonRetryableEventError';
  }
}

export function sanitizeErrorReason(error: unknown): string {
  if (error instanceof Error) {
    const label = error.name ? `${error.name}: ` : '';
    return `${label}${error.message}`.slice(0, MAX_ERROR_MESSAGE_LENGTH);
  }
  return String(error).slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

const defaultLogger: EventConsumerLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/**
 * Per-service BullMQ event consumer with:
 * - Strict runtime validation against @circleup/common DomainEvent schemas.
 * - Two-phase per-consumer deduplication by eventId (claim -> handle -> complete, release on failure).
 * - Automatic dead-letter queue routing for poison/invalid events and exhausted retries.
 */
export class BullMqEventConsumer {
  private readonly handlers = new Map<DomainEventName, EventHandler[]>();
  private readonly wildcardHandlers: EventHandler[] = [];
  private readonly prefix: string;
  private readonly queueName: string;
  private readonly dlqQueueName: string;
  private readonly concurrency: number;
  private readonly logger: EventConsumerLogger;
  private readonly deduplicationStore: EventDeduplicationStore;
  private readonly ownsDlqQueue: boolean;
  private dlqQueue?: EventQueueLike & { client?: Promise<RedisKeyValueClient> };
  private worker?: EventWorkerLike;

  constructor(private readonly options: BullMqEventConsumerOptions) {
    this.prefix = options.prefix ?? EVENT_BUS_DEFAULT_PREFIX;
    this.queueName = getEventQueueName(options.consumer, this.prefix);
    this.dlqQueueName = getDeadLetterQueueName(options.consumer, this.prefix);
    this.concurrency = options.concurrency ?? 5;
    this.logger = options.logger ?? defaultLogger;
    this.ownsDlqQueue = !options.dlqQueueFactory;

    if (options.deduplicationStore) {
      this.deduplicationStore = options.deduplicationStore;
    } else if (options.redisClientFactory) {
      this.deduplicationStore = new RedisEventDeduplicationStore(options.redisClientFactory, {
        completedTtlSeconds: options.deduplicationTtlSeconds,
        inProgressLeaseSeconds: options.inProgressLeaseSeconds,
      });
    } else if (!options.workerFactory) {
      this.deduplicationStore = new RedisEventDeduplicationStore(
        async () => {
          const dlq = this.getDlqQueue() as Queue;
          return (await dlq.client) as unknown as RedisKeyValueClient;
        },
        {
          completedTtlSeconds: options.deduplicationTtlSeconds,
          inProgressLeaseSeconds: options.inProgressLeaseSeconds,
        },
      );
    } else {
      this.deduplicationStore = new InMemoryEventDeduplicationStore({
        completedTtlSeconds: options.deduplicationTtlSeconds,
        inProgressLeaseSeconds: options.inProgressLeaseSeconds,
      });
    }
  }

  getQueueName(): string {
    return this.queueName;
  }

  getDeadLetterQueueName(): string {
    return this.dlqQueueName;
  }

  getRegisteredEventNames(): DomainEventName[] {
    return [...this.handlers.keys()];
  }

  on<K extends DomainEventName>(eventName: K, handler: EventHandler<K>): this {
    const existing = this.handlers.get(eventName) ?? [];
    existing.push(handler as EventHandler);
    this.handlers.set(eventName, existing);
    return this;
  }

  onAny(handler: EventHandler): this {
    this.wildcardHandlers.push(handler);
    return this;
  }

  private getDlqQueue(): EventQueueLike {
    if (!this.dlqQueue) {
      if (this.options.dlqQueueFactory) {
        this.dlqQueue = this.options.dlqQueueFactory(this.dlqQueueName, this.options.connection);
      } else {
        this.dlqQueue = new Queue(this.dlqQueueName, {
          connection: this.options.connection,
          defaultJobOptions: {
            removeOnComplete: { count: 5000 },
            removeOnFail: { count: 5000 },
          },
        }) as unknown as EventQueueLike & { client?: Promise<RedisKeyValueClient> };
      }
    }
    return this.dlqQueue;
  }

  private async sendToDlq(job: EventJobLike, reason: string, event?: DomainEvent): Promise<void> {
    const record: DeadLetterRecord = {
      consumer: this.options.consumer,
      sourceQueue: this.queueName,
      jobId: job.id,
      eventId: event?.eventId,
      eventName: event?.name ?? job.name,
      requestId: event?.requestId,
      attemptsMade: job.attemptsMade + 1,
      failedAt: new Date().toISOString(),
      reason,
      payload: job.data,
    };

    try {
      await this.getDlqQueue().add('dead-letter', record, {
        ...(event?.eventId ? { jobId: `${event.eventId}-dlq` } : {}),
        removeOnComplete: { count: 5000 },
        removeOnFail: { count: 5000 },
      });
    } catch (dlqError) {
      this.logger.error(
        JSON.stringify({
          msg: 'event_dlq_enqueue_failed',
          consumer: this.options.consumer,
          queue: this.dlqQueueName,
          eventId: event?.eventId,
          reason: sanitizeErrorReason(dlqError),
        }),
      );
    }
  }

  async processJob(job: EventJobLike): Promise<void> {
    const validationError = validateDomainEvent(job.data);
    if (validationError !== null || !isDomainEvent(job.data)) {
      const reason = `Invalid domain event: ${validationError ?? 'schema validation failed'}`;
      this.logger.warn(
        JSON.stringify({
          msg: 'event_invalid_sent_to_dlq',
          consumer: this.options.consumer,
          queue: this.queueName,
          jobId: job.id,
          reason,
        }),
      );
      await this.sendToDlq(job, reason);
      throw new UnrecoverableError(reason);
    }

    const event = job.data;
    const claim = await this.deduplicationStore.claim(this.options.consumer, event.eventId);
    if (claim === 'duplicate') {
      this.logger.info(
        JSON.stringify({
          msg: 'event_duplicate_skipped',
          consumer: this.options.consumer,
          eventName: event.name,
          eventId: event.eventId,
          requestId: event.requestId,
        }),
      );
      return;
    }
    if (claim === 'in_progress') {
      throw new Error(`Event ${event.eventId} is already being processed by ${this.options.consumer}.`);
    }

    const matchingHandlers = [
      ...(this.handlers.get(event.name) ?? []),
      ...this.wildcardHandlers,
    ];

    try {
      for (const handler of matchingHandlers) {
        await handler(event as DomainEventOf<typeof event.name>);
      }
      await this.deduplicationStore.complete(this.options.consumer, event.eventId);
    } catch (error) {
      await this.deduplicationStore.release(this.options.consumer, event.eventId).catch(() => undefined);

      const reason = sanitizeErrorReason(error);
      const maxAttempts = Math.max(1, job.opts.attempts ?? 1);
      const nextAttemptNumber = job.attemptsMade + 1;
      const nonRetryable = error instanceof NonRetryableEventError || error instanceof UnrecoverableError;

      if (nonRetryable || nextAttemptNumber >= maxAttempts) {
        this.logger.error(
          JSON.stringify({
            msg: 'event_sent_to_dlq',
            consumer: this.options.consumer,
            eventName: event.name,
            eventId: event.eventId,
            requestId: event.requestId,
            attemptsMade: nextAttemptNumber,
            nonRetryable,
            reason,
          }),
        );
        await this.sendToDlq(job, reason, event);
        if (nonRetryable && !(error instanceof UnrecoverableError)) {
          throw new UnrecoverableError(reason);
        }
      } else {
        this.logger.warn(
          JSON.stringify({
            msg: 'event_handler_failed_retrying',
            consumer: this.options.consumer,
            eventName: event.name,
            eventId: event.eventId,
            requestId: event.requestId,
            attempt: nextAttemptNumber,
            maxAttempts,
            reason,
          }),
        );
      }

      throw error;
    }
  }

  start(): void {
    if (this.worker) {
      return;
    }
    const processor = async (job: EventJobLike) => {
      await this.processJob(job);
    };

    if (this.options.workerFactory) {
      this.worker = this.options.workerFactory(
        this.queueName,
        processor,
        this.options.connection,
        this.concurrency,
      );
    } else {
      this.worker = new Worker(
        this.queueName,
        async (job: Job) => processor(job),
        {
          connection: this.options.connection,
          concurrency: this.concurrency,
        },
      );
    }

    this.worker.on('error', error => {
      this.logger.warn(
        JSON.stringify({
          msg: 'event_worker_error',
          consumer: this.options.consumer,
          queue: this.queueName,
          reason: sanitizeErrorReason(error),
        }),
      );
    });
  }

  async close(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
      this.worker = undefined;
    }
    if (this.dlqQueue) {
      const dlq = this.dlqQueue;
      this.dlqQueue = undefined;
      if (this.ownsDlqQueue) {
        await dlq.close();
      }
    }
  }
}
