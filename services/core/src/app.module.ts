import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { HealthController } from './health.controller';
import { AuthModule } from './auth/auth.module';
import { GrpcAuthGuard } from './auth/grpc-auth.guard';
import { GrpcErrorInterceptor } from './common/grpc-error.interceptor';
import { UsersModule } from './users/users.module';
import { GroupsModule } from './groups/groups.module';
import { InvitationsModule } from './invitations/invitations.module';
import { RulesModule } from './rules/rules.module';
import { AdminModule } from './admin/admin.module';
import { ModerationModule } from './moderation/moderation.module';
import { AuditModule } from './audit/audit.module';
import { VerificationModule } from './auth/email-verification/verification.module';
import { LoginModule } from './auth/login/login.module';
import { CoreEventsModule } from './events/events.module';
import { AdminOpsModule } from './admin-ops/admin-ops.module';
import { GuardianModule } from './guardian/guardian.module';

@Module({
  imports: [
    CoreEventsModule,
    AuthModule,
    LoginModule,
    VerificationModule,
    UsersModule,
    GroupsModule,
    InvitationsModule,
    RulesModule,
    AdminModule,
    AdminOpsModule,
    GuardianModule,
    ModerationModule,
    AuditModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: GrpcAuthGuard },
    { provide: APP_INTERCEPTOR, useClass: GrpcErrorInterceptor },
  ],
})
export class AppModule {}
