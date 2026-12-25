import { ChatService } from './chat.service';
import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { GroupsController } from './groups.controller';
import { GroupsService } from './groups.service';

@Module({
  controllers: [GroupsController],
  providers: [PrismaClient, ChatService, GroupsService],
  exports: [GroupsService],
})
export class GroupsModule {}
