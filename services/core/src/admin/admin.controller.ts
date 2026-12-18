import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class AdminController {
  @GrpcMethod('AdminService', 'SubmitReport')
  submitReport(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'SubmitReport is reserved for feature implementation' });
  }
}
