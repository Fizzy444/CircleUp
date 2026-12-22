import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';

@Module({
  controllers: [AuditController],
  providers: [PrismaClient, AuditService],
  exports: [AuditService],
})
export class AuditModule {}
