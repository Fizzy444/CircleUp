import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { AdminController } from './admin.controller';
import { AdminDirectoryController } from './directory.controller';
import { AdminDirectoryService } from './directory.service';

@Module({
  controllers: [AdminController, AdminDirectoryController],
  providers: [PrismaClient, AdminDirectoryService],
  exports: [AdminDirectoryService],
})
export class AdminModule {}
