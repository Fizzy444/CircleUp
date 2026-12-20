import { Module } from '@nestjs/common';
import { CoreClientModule } from '../core-client/core-client.module';
import { EmailVerificationController } from './email-verification.controller';
@Module({ imports: [CoreClientModule], controllers: [EmailVerificationController] })
export class EmailVerificationModule {}
