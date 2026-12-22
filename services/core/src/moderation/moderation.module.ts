import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { BlocksController, ModerationController } from './moderation.controller';
import { ModerationService } from './moderation.service';

@Module({
  controllers: [ModerationController, BlocksController],
  providers: [PrismaClient, ModerationService],
  exports: [ModerationService],
})
export class ModerationModule {}
