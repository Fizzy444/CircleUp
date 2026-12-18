import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class IdentityController {
  @GrpcMethod('IdentityService', 'GetUser')
  getUser(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'GetUser is reserved for feature implementation' });
  }
}
