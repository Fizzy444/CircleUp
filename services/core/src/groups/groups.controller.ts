import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, Payload, RpcException } from '@nestjs/microservices';
import { type ActorContext, toGrpcErrorPayload } from '@circleup/common';
import { CurrentActor } from '../auth/grpc-auth.guard';
import { GroupsService } from './groups.service';

import { ChatService } from './chat.service';
import { SocialService } from './social.service';

@Controller()
export class GroupsController {
  constructor(
    @Inject(GroupsService) private readonly groups: GroupsService,
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(SocialService) private readonly social: SocialService,
  ) {}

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

  @GrpcMethod('GroupsService', 'ListMessages')
  listMessages(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.chat.listMessages(input, actor));
  }

  @GrpcMethod('GroupsService', 'SendMessage')
  sendMessage(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.chat.write('send', input, actor));
  }

  @GrpcMethod('GroupsService', 'EditMessage')
  editMessage(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.chat.write('edit', input, actor));
  }

  @GrpcMethod('GroupsService', 'DeleteMessage')
  deleteMessage(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.chat.write('delete', input, actor));
  }

  @GrpcMethod('GroupsService', 'SendFriendRequest')
  sendFriendRequest(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.social.sendFriendRequest(input, actor));
  }

  @GrpcMethod('GroupsService', 'RespondFriendRequest')
  respondFriendRequest(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.social.respondFriendRequest(input, actor));
  }

  @GrpcMethod('GroupsService', 'CancelFriendRequest')
  cancelFriendRequest(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.social.cancelFriendRequest(input, actor));
  }

  @GrpcMethod('GroupsService', 'ListSocialOverview')
  listSocialOverview(@CurrentActor() actor: ActorContext) {
    return this.run(() => this.social.listSocialOverview(actor));
  }

  @GrpcMethod('GroupsService', 'ListDirectMessages')
  listDirectMessages(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.social.listDirectMessages(input, actor));
  }

  @GrpcMethod('GroupsService', 'SendDirectMessage')
  sendDirectMessage(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.social.sendDirectMessage(input, actor));
  }

  @GrpcMethod('GroupsService', 'LeaveGroup')
  leaveGroup(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.groups.leaveGroup(input, actor));
  }
}
