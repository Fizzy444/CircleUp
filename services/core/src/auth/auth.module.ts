import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { VerificationModule } from './email-verification/verification.module';
@Module({ imports: [VerificationModule], controllers: [AuthController], providers: [PrismaClient, AuthService] })
export class AuthModule {}
