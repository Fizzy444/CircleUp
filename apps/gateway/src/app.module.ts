import { Module } from '@nestjs/common';
import { CoreClientModule } from './core-client/core-client.module';
import { EmailVerificationModule } from './auth/email-verification.module';
import { LoginModule } from './auth/login.module';
import { HealthController } from './health/health.controller';
import { AuthModule } from './auth/auth.module';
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
@Module({ imports: [CoreClientModule, AuthModule, LoginModule, EmailVerificationModule, AdminModule, UsersModule, GroupsModule, RulesModule, NotificationsModule, LocationModule, CallsModule, ExpensesModule, MediaModule, EventsModule], controllers: [HealthController] })
export class AppModule {}
