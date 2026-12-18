import { Controller } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
@Controller()
export class HealthController {
  @GrpcMethod('HealthService', 'Check')
  check() { return { service: 'identity-groups', status: 1 }; }
}
