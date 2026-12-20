import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { VerificationEmailController } from './verification-email.controller';
@Module({ controllers: [NotificationsController, VerificationEmailController] })
export class NotificationsModule {}
