import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { GuardianController } from './guardian.controller';
import { GuardianService } from './guardian.service';

@Module({
  controllers: [GuardianController],
  providers: [PrismaClient, GuardianService],
  exports: [GuardianService],
})
export class GuardianModule {}
