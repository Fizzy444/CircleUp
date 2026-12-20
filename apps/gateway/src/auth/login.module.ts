import { Module } from '@nestjs/common';
import { CoreClientModule } from '../core-client/core-client.module';
import { LoginController } from './login.controller';
@Module({ imports: [CoreClientModule], controllers: [LoginController] })
export class LoginModule {}
