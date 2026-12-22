import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { AdaptersModule } from './adapters/adapters.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PreferencesModule } from './preferences/preferences.module';

@Module({
  imports: [AdaptersModule, NotificationsModule, PreferencesModule],
  controllers: [HealthController],
})
export class AppModule {}
