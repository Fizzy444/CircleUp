import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, Payload, RpcException } from '@nestjs/microservices';
import { type ActorContext, toGrpcErrorPayload } from '@circleup/common';
import { CurrentActor, Roles } from '../auth/grpc-auth.guard';
import { RulesService } from './rules.service';

@Controller()
export class RulesController {
  constructor(@Inject(RulesService) private readonly rules: RulesService) {}

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw new RpcException(toGrpcErrorPayload(error));
    }
  }

  @Roles('ADMIN')
  @GrpcMethod('RulesService', 'UpdateRule')
  updateRule(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.rules.updateRule(input, actor));
  }

  @GrpcMethod('RulesService', 'GetEffectiveRules')
  getEffectiveRules(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.rules.getEffectiveRules(input, actor));
  }

  @GrpcMethod('RulesService', 'GetEffectiveConfiguration')
  getEffectiveConfiguration(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.rules.getEffectiveConfiguration(input, actor));
  }

  @GrpcMethod('RulesService', 'CheckRule')
  checkRule(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.rules.checkRule(input, actor));
  }

  @Roles('ADMIN', 'MODERATOR')
  @GrpcMethod('RulesService', 'ListRuleVersions')
  listRuleVersions(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.rules.listRuleVersions(input, actor));
  }

  @Roles('ADMIN')
  @GrpcMethod('RulesService', 'RollbackRule')
  rollbackRule(@Payload() input: Record<string, unknown>, @CurrentActor() actor: ActorContext) {
    return this.run(() => this.rules.rollbackRule(input, actor));
  }
}
