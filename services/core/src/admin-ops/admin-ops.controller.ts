import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import type { ActorContext } from '@circleup/common';
import { CurrentActor, Roles } from '../auth/grpc-auth.guard';
import { AdminOpsService } from './admin-ops.service';

@Roles('ADMIN', 'MODERATOR')
@Controller()
export class AdminOpsController {
  constructor(@Inject(AdminOpsService) private readonly ops: AdminOpsService) {}

  @GrpcMethod('AdminIdentityGroupOpsService', 'GetUserDetails')
  getUserDetails(input: { userId?: unknown }, @CurrentActor() actor: ActorContext) {
    return this.ops.getUserDetails(actor, input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminIdentityGroupOpsService', 'RevokeUserSessions')
  revokeUserSessions(
    input: { userId?: unknown; reason?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.ops.revokeUserSessions(actor, input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminIdentityGroupOpsService', 'ForceVerifyEmail')
  forceVerifyEmail(
    input: { userId?: unknown; reason?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.ops.forceVerifyEmail(actor, input);
  }

  @GrpcMethod('AdminIdentityGroupOpsService', 'GetGroupMembers')
  getGroupMembers(input: { groupId?: unknown }, @CurrentActor() actor: ActorContext) {
    return this.ops.getGroupMembers(actor, input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminIdentityGroupOpsService', 'RemoveGroupMember')
  removeGroupMember(
    input: { groupId?: unknown; userId?: unknown; reason?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.ops.removeGroupMember(actor, input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminIdentityGroupOpsService', 'TransferGroupOwnership')
  transferGroupOwnership(
    input: { groupId?: unknown; newOwnerId?: unknown; reason?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.ops.transferGroupOwnership(actor, input);
  }
}
