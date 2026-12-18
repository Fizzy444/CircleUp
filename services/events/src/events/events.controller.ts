import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class EventsController {
  @GrpcMethod('EventsService', 'CreateEvent')
  createEvent(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'CreateEvent is reserved for feature implementation' });
  }
  @GrpcMethod('EventsService', 'SetRSVP')
  setRSVP(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'SetRSVP is reserved for feature implementation' });
  }
  @GrpcMethod('EventsService', 'CancelEvent')
  cancelEvent(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'CancelEvent is reserved for feature implementation' });
  }
}
