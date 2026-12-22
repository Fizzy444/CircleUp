import { Module } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma';
import { PreferencesController } from './preferences.controller';
import { PreferencesService } from './preferences.service';
import { DefaultGuardianAuthorizer, GUARDIAN_AUTHORIZER } from './preferences.types';

@Module({
  controllers: [PreferencesController],
  providers: [
    PrismaClient,
    {
      provide: GUARDIAN_AUTHORIZER,
      useClass: DefaultGuardianAuthorizer,
    },
    PreferencesService,
  ],
  exports: [PreferencesService],
})
export class PreferencesModule {}
