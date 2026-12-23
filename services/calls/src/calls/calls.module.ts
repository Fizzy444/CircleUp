import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { resolve } from 'node:path';
import { PrismaClient } from '../../generated/prisma';
import { coreGrpcAddress, notificationsGrpcAddress } from '../config';
import { CallsEventsService } from './calls-events.service';
import { CallsLifecycleWorker } from './calls-lifecycle.worker';
import { CallsController } from './calls.controller';
import { CallsService } from './calls.service';
import { CORE_GRPC, NOTIFICATIONS_GRPC } from './calls.types';
import { CoreClientService } from './core-client.service';
import { LiveKitService } from './livekit.service';
import { NotificationsClientService } from './notifications-client.service';

const protoRoot = resolve(__dirname, '../../../../packages/proto');

@Module({
  imports: [
    ClientsModule.register([
      {
        name: CORE_GRPC,
        transport: Transport.GRPC,
        options: {
          url: coreGrpcAddress,
          package: ['groups.v1', 'rules.v1'],
          protoPath: ['groups/v1/groups.proto', 'rules/v1/rules.proto'].map(file => resolve(protoRoot, file)),
          loader: { includeDirs: [protoRoot] },
        },
      },
      {
        name: NOTIFICATIONS_GRPC,
        transport: Transport.GRPC,
        options: {
          url: notificationsGrpcAddress,
          package: ['notifications.v1'],
          protoPath: ['notifications/v1/notifications.proto'].map(file => resolve(protoRoot, file)),
          loader: { includeDirs: [protoRoot] },
        },
      },
    ]),
  ],
  controllers: [CallsController],
  providers: [
    PrismaClient,
    CoreClientService,
    LiveKitService,
    NotificationsClientService,
    CallsEventsService,
    CallsService,
    CallsLifecycleWorker,
  ],
  exports: [CallsService],
})
export class CallsModule {}
