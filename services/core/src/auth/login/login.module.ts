import { Module } from '@nestjs/common';
import { PrismaClient } from '../../../generated/prisma';
import { LoginController } from './login.controller';
import { LoginService } from './login.service';
import { RefreshService } from './refresh.service';
@Module({ controllers: [LoginController], providers: [PrismaClient, LoginService, RefreshService] })
export class LoginModule {}
