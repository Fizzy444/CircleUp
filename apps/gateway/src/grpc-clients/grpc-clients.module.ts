import { Global, Module } from '@nestjs/common';
import { ClientsModule } from '@nestjs/microservices';
import { buildAllGatewayClientOptions } from './service-registry';

@Global()
@Module({
  imports: [ClientsModule.register(buildAllGatewayClientOptions())],
  exports: [ClientsModule],
})
export class GrpcClientsModule {}
