import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { Roles } from '../auth/grpc-auth.guard';

@Roles('ADMIN', 'MODERATOR')
@Controller()
export class ModerationController {
  @GrpcMethod('AdminService', 'ModerateReport')
  moderateReport(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'ModerateReport is reserved for feature implementation' });
  }
}
