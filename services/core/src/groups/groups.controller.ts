import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, Payload, RpcException } from '@nestjs/microservices';
import { type ActorContext, toGrpcErrorPayload } from '@circleup/common';
import { CurrentActor } from '../auth/grpc-auth.guard';
import { GroupsService } from './groups.service';

@Controller()
export class GroupsController {
  constructor(@Inject(GroupsService) private readonly groups: GroupsService) {}

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw new RpcException(toGrpcErrorPayload(error));
    }
  }

  @GrpcMethod('GroupsService', 'GetMembership')
  getMembership(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.getMembership(input, actor));
  }

  @GrpcMethod('GroupsService', 'CreateGroup')
  createGroup(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.createGroup(input, actor));
  }

  @GrpcMethod('GroupsService', 'GetGroup')
  getGroup(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.getGroup(input, actor));
  }

  @GrpcMethod('GroupsService', 'ListMyGroups')
  listMyGroups(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.listMyGroups(input, actor));
  }

  @GrpcMethod('GroupsService', 'ListMembers')
  listMembers(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.listMembers(input, actor));
  }

  @GrpcMethod('GroupsService', 'UpdateMemberRole')
  updateMemberRole(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.updateMemberRole(input, actor));
  }

  @GrpcMethod('GroupsService', 'UpdateGroupState')
  updateGroupState(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.updateGroupState(input, actor));
  }

  @GrpcMethod('GroupsService', 'RemoveMember')
  removeMember(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.removeMember(input, actor));
  }

  @GrpcMethod('GroupsService', 'TransferOwnership')
  transferOwnership(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.transferOwnership(input, actor));
  }

  @GrpcMethod('GroupsService', 'LeaveGroup')
  leaveGroup(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.leaveGroup(input, actor));
  }
}
