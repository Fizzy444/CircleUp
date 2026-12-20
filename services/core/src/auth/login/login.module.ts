import { Module } from '@nestjs/common';
import { PrismaClient } from '../../../generated/prisma';
import { LoginController } from './login.controller';
import { LoginService } from './login.service';
@Module({ controllers: [LoginController], providers: [PrismaClient, LoginService] })
export class LoginModule {}
