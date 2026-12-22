import { Global, Inject, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { getEventBusConfig } from '@circleup/config';
import type { EventPublisher } from '@circleup/common';
import { BullMqEventPublisher, NoopEventPublisher, toBullMqConnection } from '@circleup/event-bus';

export const EVENT_PUBLISHER = Symbol('CIRCLEUP_EVENT_PUBLISHER');

@Global()
@Module({
  providers: [
    {
      provide: EVENT_PUBLISHER,
      useFactory: (): EventPublisher => {
        const logger = new Logger('CoreEventsModule');
        const config = getEventBusConfig();
        if (!config.enabled) {
          logger.log('Event bus disabled (set EVENT_BUS_ENABLED=true to publish domain events to Redis/BullMQ).');
          return new NoopEventPublisher(config.prefix);
        }
        logger.log(
          `Event bus publisher enabled (prefix=${config.prefix}, redis=${config.redis.host}:${config.redis.port}/${config.redis.db}).`,
        );
        return new BullMqEventPublisher({
          connection: toBullMqConnection(config.redis),
          prefix: config.prefix,
          defaultAttempts: config.attempts,
          defaultBackoffDelayMs: config.backoffDelayMs,
        });
      },
    },
  ],
  exports: [EVENT_PUBLISHER],
})
export class CoreEventsModule implements OnModuleDestroy {
  constructor(@Inject(EVENT_PUBLISHER) private readonly publisher: EventPublisher) {}

  async onModuleDestroy(): Promise<void> {
    await this.publisher.close();
  }
}
