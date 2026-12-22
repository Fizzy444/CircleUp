import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { resolve } from 'node:path';
import { PrismaClient } from '../../generated/prisma';
import { coreGrpcAddress } from '../config';
import { CoreClientService } from './core-client.service';
import { LocationEventsService } from './location-events.service';
import { LocationExpiryWorker } from './location-expiry.worker';
import { LocationController } from './location.controller';
import { LocationService } from './location.service';
import { CORE_GRPC } from './location.types';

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
    ]),
  ],
  controllers: [LocationController],
  providers: [PrismaClient, CoreClientService, LocationEventsService, LocationService, LocationExpiryWorker],
  exports: [LocationService],
})
export class LocationModule {}
