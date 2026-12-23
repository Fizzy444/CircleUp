import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { RulesModule } from '../rules/rules.module';
import { InvitationsController } from './invitations.controller';
import { InvitationsService } from './invitations.service';

@Module({
  imports: [RulesModule],
  controllers: [InvitationsController],
  providers: [PrismaClient, InvitationsService],
  exports: [InvitationsService],
})
export class InvitationsModule {}
