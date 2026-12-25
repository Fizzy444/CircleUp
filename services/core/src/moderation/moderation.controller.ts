import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, Payload } from '@nestjs/microservices';
import type { ActorContext } from '@circleup/common';
import { CurrentActor, Roles } from '../auth/grpc-auth.guard';
import { ModerationService } from './moderation.service';

@Roles('ADMIN', 'MODERATOR')
@Controller()
export class ModerationController {
  constructor(@Inject(ModerationService) private readonly moderation: ModerationService) {}

  @GrpcMethod('AdminService', 'ModerateReport')
  moderateReport(
    @Payload() input: { reportId?: unknown; status?: unknown; reason?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.moderation.moderateReport(actor, input);
  }

  @GrpcMethod('ModerationQueueService', 'ListReports')
  listReports(
    @Payload() input: { status?: unknown; page?: { limit?: number; cursor?: string } },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.moderation.listReports(actor, input);
  }

  @GrpcMethod('ModerationQueueService', 'GetReport')
  getReport(@Payload() input: { reportId?: unknown }, @CurrentActor() actor: ActorContext) {
    return this.moderation.getReport(actor, input);
  }
}

@Controller()
export class BlocksController {
  constructor(@Inject(ModerationService) private readonly moderation: ModerationService) {}

  @GrpcMethod('ModerationQueueService', 'CreateBlock')
  createBlock(
    @Payload() input: { blockedUserId?: unknown; reason?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.moderation.createBlock(actor, input);
  }

  @GrpcMethod('ModerationQueueService', 'RemoveBlock')
  removeBlock(@Payload() input: { blockedUserId?: unknown }, @CurrentActor() actor: ActorContext) {
    return this.moderation.removeBlock(actor, input);
  }

  @GrpcMethod('ModerationQueueService', 'ListBlocks')
  listBlocks(@Payload() input: { page?: { limit?: number; cursor?: string } }, @CurrentActor() actor: ActorContext) {
    return this.moderation.listBlocks(actor, input);
  }

  @GrpcMethod('ModerationQueueService', 'CheckBlocked')
  checkBlocked(@Payload() input: { userAId?: unknown; userBId?: unknown }, @CurrentActor() actor: ActorContext) {
    return this.moderation.checkBlocked(actor, input);
  }
}
