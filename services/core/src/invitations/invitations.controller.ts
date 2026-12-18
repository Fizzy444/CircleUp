import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class InvitationsController {
  @GrpcMethod('GroupsService', 'InviteMember')
  inviteMember(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'InviteMember is reserved for feature implementation' });
  }
}
