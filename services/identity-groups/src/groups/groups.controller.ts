import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class GroupsController {
  @GrpcMethod('GroupsService', 'GetMembership')
  getMembership(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'GetMembership is reserved for feature implementation' });
  }
  @GrpcMethod('GroupsService', 'CreateGroup')
  createGroup(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'CreateGroup is reserved for feature implementation' });
  }
  @GrpcMethod('GroupsService', 'InviteMember')
  inviteMember(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'InviteMember is reserved for feature implementation' });
  }
}
