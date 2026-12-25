import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { resolve } from 'node:path';
import { PrismaClient } from '../../../generated/prisma';
import { VerificationService, VERIFICATION_EMAIL_GRPC } from './verification.service';
import { PasswordResetService } from './password-reset.service';
import { VerificationController } from './verification.controller';

const protoRoot = resolve(__dirname, '../../../../../packages/proto');
@Module({
  imports: [
    ClientsModule.register([
      {
        name: VERIFICATION_EMAIL_GRPC,
        transport: Transport.GRPC,
        options: {
          url: process.env.NOTIFICATIONS_GRPC_ADDRESS ?? 'localhost:50053',
          package: 'notifications.v1',
          protoPath: resolve(protoRoot, 'notifications/v1/verification_email.proto'),
        },
      },
    ]),
  ],
  controllers: [VerificationController],
  providers: [PrismaClient, VerificationService, PasswordResetService],
  exports: [VerificationService, PasswordResetService],
})
export class VerificationModule {}
