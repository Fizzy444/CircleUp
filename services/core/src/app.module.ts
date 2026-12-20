import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { GroupsModule } from './groups/groups.module';
import { InvitationsModule } from './invitations/invitations.module';
import { RulesModule } from './rules/rules.module';
import { AdminModule } from './admin/admin.module';
import { ModerationModule } from './moderation/moderation.module';
import { AuditModule } from './audit/audit.module';
import { VerificationModule } from './auth/email-verification/verification.module';
import { LoginModule } from './auth/login/login.module';
@Module({ imports: [AuthModule, LoginModule, VerificationModule, UsersModule, GroupsModule, InvitationsModule, RulesModule, AdminModule, ModerationModule, AuditModule], controllers: [HealthController] })
export class AppModule {}
