import { Module } from '@nestjs/common';
import { CoreClientModule } from '../core-client/core-client.module';
@Module({ imports: [CoreClientModule] })
export class GroupsModule {}
