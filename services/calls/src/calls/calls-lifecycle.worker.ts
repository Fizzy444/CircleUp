import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { lifecycleSweepMs, redisUrl } from '../config';
import { CallsService } from './calls.service';

const QUEUE_NAME = 'calls-lifecycle';
const JOB_NAME = 'enforce-call-limits';

@Injectable()
export class CallsLifecycleWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CallsLifecycleWorker.name);
  private queueConnection?: Redis;
  private workerConnection?: Redis;
  private queue?: Queue;
  private worker?: Worker;

  constructor(@Inject(CallsService) private readonly calls: CallsService) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_LIFECYCLE_WORKER === 'true') return;
    try {
      this.queueConnection = new Redis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
      this.workerConnection = new Redis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
      await this.queueConnection.connect();
      await this.workerConnection.connect();

      this.queue = new Queue(QUEUE_NAME, { connection: this.queueConnection });
      this.worker = new Worker(
        QUEUE_NAME,
        async () => {
          const result = await this.calls.enforceLifecycleLimits();
          if (result.cancelledPending > 0 || result.endedExpired > 0) {
            this.logger.log(JSON.stringify({ msg: 'calls_lifecycle_sweep', ...result }));
          }
        },
        { connection: this.workerConnection, concurrency: 1 },
      );
      this.worker.on('error', err => {
        this.logger.warn(`Calls lifecycle worker warning: ${err.message}`);
      });

      await this.queue.add(
        JOB_NAME,
        {},
        {
          jobId: 'calls-lifecycle-repeat',
          repeat: { every: lifecycleSweepMs },
          removeOnComplete: 10,
          removeOnFail: 25,
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`Calls lifecycle worker disabled until Redis is reachable: ${message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    await this.workerConnection?.quit().catch(() => undefined);
    await this.queueConnection?.quit().catch(() => undefined);
  }
}
