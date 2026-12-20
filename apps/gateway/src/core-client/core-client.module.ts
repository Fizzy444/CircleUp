import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { resolve } from 'node:path';

export const CORE_GRPC = 'CORE_GRPC';
const protoRoot = resolve(__dirname, '../../../../packages/proto');

@Module({
  imports: [ClientsModule.register([{
    name: CORE_GRPC,
    transport: Transport.GRPC,
    options: {
      url: process.env.CORE_GRPC_ADDRESS ?? 'localhost:50051',
      package: ['common.v1', 'identity.v1', 'groups.v1', 'rules.v1', 'admin.v1'],
      protoPath: [
        'common/v1/health.proto',
        'identity/v1/identity.proto',
        'identity/v1/login.proto',
        'identity/v1/verification.proto',
        'groups/v1/groups.proto',
        'rules/v1/rules.proto',
        'admin/v1/admin.proto',
      ].map(file => resolve(protoRoot, file)),
      loader: { includeDirs: [protoRoot] },
    },
  }])],
  exports: [ClientsModule],
})
export class CoreClientModule {}
