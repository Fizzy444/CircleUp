import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class CallsController {
  @GrpcMethod('CallsService', 'StartCall')
  startCall(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'StartCall is reserved for feature implementation' });
  }
  @GrpcMethod('CallsService', 'JoinCall')
  joinCall(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'JoinCall is reserved for feature implementation' });
  }
  @GrpcMethod('CallsService', 'EndCall')
  endCall(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'EndCall is reserved for feature implementation' });
  }
}
