import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, Payload, RpcException } from '@nestjs/microservices';
import { type ActorContext, toGrpcErrorPayload } from '@circleup/common';
import { CurrentActor } from '../auth/grpc-auth.guard';
import { InvitationsService } from './invitations.service';

@Controller()
export class InvitationsController {
  constructor(@Inject(InvitationsService) private readonly invitations: InvitationsService) {}

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw new RpcException(toGrpcErrorPayload(error));
    }
  }

  @GrpcMethod('GroupsService', 'InviteMember')
  inviteMember(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.invitations.inviteMember(input, actor));
  }

  @GrpcMethod('GroupsService', 'AcceptInvitation')
  acceptInvitation(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.invitations.acceptInvitation(input, actor));
  }

  @GrpcMethod('GroupsService', 'DeclineInvitation')
  declineInvitation(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.invitations.declineInvitation(input, actor));
  }

  @GrpcMethod('GroupsService', 'ListInvitations')
  listInvitations(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.invitations.listInvitations(input, actor));
  }

  @GrpcMethod('GroupsService', 'RevokeInvitation')
  revokeInvitation(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.invitations.revokeInvitation(input, actor));
  }

  @GrpcMethod('GroupsService', 'InviteMemberByContact')
  inviteMemberByContact(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.invitations.inviteMemberByContact(input, actor));
  }
}
