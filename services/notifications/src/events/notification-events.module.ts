import { Global, Module } from '@nestjs/common';
import { NotificationEventsConsumer } from './notification-events.consumer';

@Global()
@Module({
  providers: [NotificationEventsConsumer],
  exports: [NotificationEventsConsumer],
})
export class NotificationEventsModule {}
