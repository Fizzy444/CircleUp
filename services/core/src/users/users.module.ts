import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { ActiveAccountService } from '../auth/active-account.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [PrismaClient, ActiveAccountService, UsersService],
})
export class UsersModule {}
