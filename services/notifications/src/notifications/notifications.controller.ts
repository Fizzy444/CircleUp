import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class NotificationsController {
  @GrpcMethod('NotificationsService', 'EnqueueNotification')
  enqueueNotification(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'EnqueueNotification is reserved for feature implementation' });
  }
  @GrpcMethod('NotificationsService', 'ListNotifications')
  listNotifications(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'ListNotifications is reserved for feature implementation' });
  }
}
