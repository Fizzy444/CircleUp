import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { RulesCacheService } from './rules-cache.service';
import { RulesController } from './rules.controller';
import { RulesService } from './rules.service';

@Module({
  controllers: [RulesController],
  providers: [PrismaClient, RulesCacheService, RulesService],
  exports: [RulesService, RulesCacheService],
})
export class RulesModule {}
