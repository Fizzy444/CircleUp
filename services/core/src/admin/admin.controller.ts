import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, Payload } from '@nestjs/microservices';
import type { ActorContext } from '@circleup/common';
import { CurrentActor } from '../auth/grpc-auth.guard';
import { ModerationService } from '../moderation/moderation.service';

@Controller()
export class AdminController {
  constructor(@Inject(ModerationService) private readonly moderation: ModerationService) {}

  @GrpcMethod('AdminService', 'SubmitReport')
  submitReport(
    @Payload() input: { targetType?: unknown; targetId?: unknown; reason?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.moderation.submitReport(actor, input);
  }
}
