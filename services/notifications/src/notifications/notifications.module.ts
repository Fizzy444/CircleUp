import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { NotificationEventsModule } from '../events/notification-events.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { NotificationEventsRegistrar } from './notification-events.registrar';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NoopPushDispatcher, PUSH_DISPATCHER } from './push-dispatch.port';
import { VerificationEmailController } from './verification-email.controller';

@Module({
  imports: [NotificationEventsModule, PreferencesModule],
  controllers: [NotificationsController, VerificationEmailController],
  providers: [
    PrismaClient,
    { provide: PUSH_DISPATCHER, useClass: NoopPushDispatcher },
    NotificationsService,
    NotificationEventsRegistrar,
  ],
  exports: [NotificationsService, PUSH_DISPATCHER],
})
export class NotificationsModule {}
