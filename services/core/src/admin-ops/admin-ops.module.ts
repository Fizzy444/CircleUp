import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { AdminOpsController } from './admin-ops.controller';
import { AdminOpsService } from './admin-ops.service';

@Module({
  controllers: [AdminOpsController],
  providers: [PrismaClient, AdminOpsService],
  exports: [AdminOpsService],
})
export class AdminOpsModule {}
