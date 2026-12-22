import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { expirySweepMs, redisUrl } from '../config';
import { LocationService } from './location.service';

const QUEUE_NAME = 'location-expiry';
const JOB_NAME = 'expire-stale-records';

@Injectable()
export class LocationExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LocationExpiryWorker.name);
  private queueConnection?: Redis;
  private workerConnection?: Redis;
  private queue?: Queue;
  private worker?: Worker;

  constructor(@Inject(LocationService) private readonly location: LocationService) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_EXPIRY_WORKER === 'true') return;
    try {
      this.queueConnection = new Redis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
      this.workerConnection = new Redis(redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
      await this.queueConnection.connect();
      await this.workerConnection.connect();

      this.queue = new Queue(QUEUE_NAME, { connection: this.queueConnection });
      this.worker = new Worker(
        QUEUE_NAME,
        async () => {
          const result = await this.location.expireStaleRecords();
          if (result.expiredSessions > 0 || result.expiredPins > 0) {
            this.logger.log(JSON.stringify({ msg: 'expiry_sweep_completed', ...result }));
          }
        },
        { connection: this.workerConnection, concurrency: 1 },
      );
      this.worker.on('error', err => {
        this.logger.warn(`Expiry worker warning: ${err.message}`);
      });

      await this.queue.add(
        JOB_NAME,
        {},
        {
          jobId: 'location-expiry-repeat',
          repeat: { every: expirySweepMs },
          removeOnComplete: 10,
          removeOnFail: 25,
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`Location expiry worker disabled until Redis is reachable: ${message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    await this.workerConnection?.quit().catch(() => undefined);
    await this.queueConnection?.quit().catch(() => undefined);
  }
}
