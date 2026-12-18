import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class RulesController {
  @GrpcMethod('RulesService', 'GetEffectiveRules')
  getEffectiveRules(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'GetEffectiveRules is reserved for feature implementation' });
  }
  @GrpcMethod('RulesService', 'CheckRule')
  checkRule(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'CheckRule is reserved for feature implementation' });
  }
}
