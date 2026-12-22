import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { NotificationsModule } from './notifications/notifications.module';
import { NotificationEventsModule } from './events/notification-events.module';
@Module({ imports: [NotificationEventsModule, NotificationsModule], controllers: [HealthController] })
export class AppModule {}
