import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { RulesModule } from './rules/rules.module';
@Module({ imports: [RulesModule], controllers: [HealthController] })
export class AppModule {}
