import { Module } from '@nestjs/common';
import { optionalEnv } from '@circleup/config';
import { PrismaClient } from '../../generated/prisma';
import { PUSH_DISPATCHER } from '../notifications/push-dispatch.port';
import { DeviceTokensService } from './device-tokens.service';
import { FCM_TRANSPORT, FcmHttpV1Transport, FcmPushDispatcher, MockFcmTransport, type FcmTransportPort } from './fcm-push.dispatcher';
import { PushController } from './push.controller';

@Module({
  controllers: [PushController],
  providers: [
    PrismaClient,
    DeviceTokensService,
    {
      provide: FCM_TRANSPORT,
      useFactory: (): FcmTransportPort => {
        const projectId = optionalEnv('FCM_PROJECT_ID');
        const accessToken = optionalEnv('FCM_ACCESS_TOKEN');
        if (projectId && accessToken) {
          return new FcmHttpV1Transport(projectId, accessToken);
        }
        return new MockFcmTransport();
      },
    },
    FcmPushDispatcher,
    { provide: PUSH_DISPATCHER, useExisting: FcmPushDispatcher },
  ],
  exports: [DeviceTokensService, FcmPushDispatcher, PUSH_DISPATCHER],
})
export class PushModule {}
