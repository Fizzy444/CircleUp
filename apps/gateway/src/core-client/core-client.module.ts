import { Module } from '@nestjs/common';
import { GrpcClientsModule } from '../grpc-clients/grpc-clients.module';

export { CORE_GRPC } from '../grpc-clients/service-registry';

@Module({
  imports: [GrpcClientsModule],
  exports: [GrpcClientsModule],
})
export class CoreClientModule {}
