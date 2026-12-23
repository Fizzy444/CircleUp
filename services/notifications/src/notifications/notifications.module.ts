import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { NotificationEventsModule } from '../events/notification-events.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { PushModule } from '../push/push.module';
import { NotificationEventsRegistrar } from './notification-events.registrar';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { VerificationEmailController } from './verification-email.controller';

@Module({
  imports: [NotificationEventsModule, PreferencesModule, PushModule],
  controllers: [NotificationsController, VerificationEmailController],
  providers: [PrismaClient, NotificationsService, NotificationEventsRegistrar],
  exports: [NotificationsService],
})
export class NotificationsModule {}
