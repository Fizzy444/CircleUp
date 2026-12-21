import { Controller } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { PublicRpc } from './auth/grpc-auth.guard';

@Controller()
export class HealthController {
  @PublicRpc()
  @GrpcMethod('HealthService', 'Check')
  check() { return { service: 'core', status: 1 }; }
}
