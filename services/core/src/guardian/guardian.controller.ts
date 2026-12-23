import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, Payload, RpcException } from '@nestjs/microservices';
import { type ActorContext, toGrpcErrorPayload } from '@circleup/common';
import { CurrentActor } from '../auth/grpc-auth.guard';
import { GuardianService } from './guardian.service';

@Controller()
export class GuardianController {
  constructor(@Inject(GuardianService) private readonly guardian: GuardianService) {}

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw new RpcException(toGrpcErrorPayload(error));
    }
  }

  @GrpcMethod('GuardianService', 'RequestGuardianLink')
  requestGuardianLink(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.guardian.requestGuardianLink(input, actor));
  }

  @GrpcMethod('GuardianService', 'RespondGuardianLink')
  respondGuardianLink(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.guardian.respondGuardianLink(input, actor));
  }

  @GrpcMethod('GuardianService', 'RevokeGuardianLink')
  revokeGuardianLink(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.guardian.revokeGuardianLink(input, actor));
  }

  @GrpcMethod('GuardianService', 'RecordConsent')
  recordConsent(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.guardian.recordConsent(input, actor));
  }

  @GrpcMethod('GuardianService', 'ListGuardianLinks')
  listGuardianLinks(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.guardian.listGuardianLinks(input, actor));
  }

  @GrpcMethod('GuardianService', 'ListConsentRecords')
  listConsentRecords(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.guardian.listConsentRecords(input, actor));
  }

  @GrpcMethod('GuardianService', 'CheckGuardianRelationship')
  checkGuardianRelationship(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.guardian.checkGuardianRelationship(input, actor));
  }
}
