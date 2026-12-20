import { Module } from '@nestjs/common';
import { CoreClientModule } from '../core-client/core-client.module';
import { AuthController } from './auth.controller';
@Module({ imports: [CoreClientModule], controllers: [AuthController] })
export class AuthModule {}
