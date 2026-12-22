import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { ModerationModule } from '../moderation/moderation.module';
import { AdminController } from './admin.controller';
import { AdminDirectoryController } from './directory.controller';
import { AdminDirectoryService } from './directory.service';

@Module({
  imports: [ModerationModule],
  controllers: [AdminController, AdminDirectoryController],
  providers: [PrismaClient, AdminDirectoryService],
  exports: [AdminDirectoryService],
})
export class AdminModule {}
