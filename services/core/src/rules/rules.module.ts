import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { RulesController } from './rules.controller';
import { RulesService } from './rules.service';

@Module({
  controllers: [RulesController],
  providers: [PrismaClient, RulesService],
  exports: [RulesService],
})
export class RulesModule {}
