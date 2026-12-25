import { Module } from '@nestjs/common';
import { GrpcClientsModule } from './grpc-clients/grpc-clients.module';
import { HealthController } from './health/health.controller';
import { AdminModule } from './admin/admin.module';
import { UsersModule } from './users/users.module';
import { GroupsModule } from './groups/groups.module';
import { RulesModule } from './rules/rules.module';
import { NotificationsModule } from './notifications/notifications.module';
import { LocationModule } from './location/location.module';
import { CallsModule } from './calls/calls.module';
import { ExpensesModule } from './expenses/expenses.module';
import { MediaModule } from './media/media.module';
import { EventsModule } from './events/events.module';

@Module({
  imports: [
    GrpcClientsModule,
    AdminModule,
    UsersModule,
    GroupsModule,
    RulesModule,
    NotificationsModule,
    LocationModule,
    CallsModule,
    ExpensesModule,
    MediaModule,
    EventsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
