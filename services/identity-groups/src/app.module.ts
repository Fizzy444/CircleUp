import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { IdentityModule } from './identity/identity.module';
import { GroupsModule } from './groups/groups.module';
@Module({ imports: [IdentityModule, GroupsModule], controllers: [HealthController] })
export class AppModule {}
