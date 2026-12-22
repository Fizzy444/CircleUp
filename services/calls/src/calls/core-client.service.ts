import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Metadata, status } from '@grpc/grpc-js';
import { ClientGrpc, RpcException } from '@nestjs/microservices';
import { firstValueFrom, Observable } from 'rxjs';
import { applyActorMetadata, GrpcAppError } from '@circleup/common';
import {
  callsFeatureRuleKey,
  callsMaxDurationRuleKey,
  callsMaxParticipantsRuleKey,
  defaultMaxDurationSeconds,
  defaultMaxParticipants,
  grpcDeadlineMs,
} from '../config';
import { ActorContext, CORE_GRPC, throwRpc } from './calls.types';

export interface MembershipInfo {
  membershipId: string;
  groupRole: string;
}

export interface CallLimits {
  maxParticipants: number;
  maxDurationSeconds: number;
}

export interface CoreCallsPort {
  assertMembership(groupId: string, actor: ActorContext): Promise<MembershipInfo>;
  assertCallsFeatureEnabled(actor: ActorContext): Promise<void>;
  getCallLimits(actor: ActorContext): Promise<CallLimits>;
}

interface GroupsGrpcClient {
  getMembership(
    request: { groupId: string; userId: string },
    metadata: Metadata,
    options: { deadline: Date },
  ): Observable<{ membershipId: string; groupRole: string }>;
}

interface RulesGrpcClient {
  checkRule(
    request: { key: string; regionId: string; organizationId: string; candidateJson: string },
    metadata: Metadata,
    options: { deadline: Date },
  ): Observable<{ allowed: boolean }>;
  getEffectiveRules(
    request: { regionId: string; organizationId: string },
    metadata: Metadata,
    options: { deadline: Date },
  ): Observable<{ rules?: Array<{ key: string; valueJson: string }> }>;
}

function parsePositiveRuleInt(valueJson: string | undefined, fallback: number): number {
  if (!valueJson) return fallback;
  try {
    const parsed = JSON.parse(valueJson) as unknown;
    return typeof parsed === 'number' && Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

@Injectable()
export class CoreClientService implements OnModuleInit, CoreCallsPort {
  private groupsClient!: GroupsGrpcClient;
  private rulesClient!: RulesGrpcClient;

  constructor(@Inject(CORE_GRPC) private readonly core: ClientGrpc) {}

  onModuleInit(): void {
    this.groupsClient = this.core.getService<GroupsGrpcClient>('GroupsService');
    this.rulesClient = this.core.getService<RulesGrpcClient>('RulesService');
  }

  private buildMetadata(actor: ActorContext): Metadata {
    const metadata = new Metadata();
    applyActorMetadata(metadata, actor);
    return metadata;
  }

  async assertMembership(groupId: string, actor: ActorContext): Promise<MembershipInfo> {
    const deadline = new Date(Date.now() + grpcDeadlineMs);
    try {
      return await firstValueFrom(
        this.groupsClient.getMembership({ groupId, userId: actor.userId }, this.buildMetadata(actor), { deadline }),
      );
    } catch (error) {
      const code = (error as { code?: number }).code;
      if (code === status.NOT_FOUND || code === status.PERMISSION_DENIED) {
        throwRpc(GrpcAppError.permissionDenied('User is not a member of this group.', actor.requestId));
      }
      if (code === status.UNAUTHENTICATED) {
        throwRpc(GrpcAppError.unauthenticated('Authentication failed.', actor.requestId));
      }
      if (code === status.UNIMPLEMENTED) {
        throwRpc(GrpcAppError.unimplemented('Group membership service is not yet implemented.', actor.requestId));
      }
      if (code === status.DEADLINE_EXCEEDED) {
        throwRpc(GrpcAppError.deadlineExceeded('Core membership lookup timed out.', actor.requestId));
      }
      throwRpc(GrpcAppError.unavailable('Unable to verify group membership.', actor.requestId));
    }
  }

  async assertCallsFeatureEnabled(actor: ActorContext): Promise<void> {
    const deadline = new Date(Date.now() + grpcDeadlineMs);
    try {
      const result = await firstValueFrom(
        this.rulesClient.checkRule(
          { key: callsFeatureRuleKey, regionId: '', organizationId: '', candidateJson: 'true' },
          this.buildMetadata(actor),
          { deadline },
        ),
      );
      if (!result.allowed) {
        throwRpc(GrpcAppError.permissionDenied('Calls are currently disabled by policy.', actor.requestId));
      }
    } catch (error) {
      if (error instanceof RpcException) throw error;
      const code = (error as { code?: number }).code;
      if (code === status.PERMISSION_DENIED) {
        throwRpc(GrpcAppError.permissionDenied('Calls are currently disabled by policy.', actor.requestId));
      }
      if (code === status.UNIMPLEMENTED) {
        throwRpc(GrpcAppError.unimplemented('Rules evaluation service is not yet implemented.', actor.requestId));
      }
      if (code === status.DEADLINE_EXCEEDED) {
        throwRpc(GrpcAppError.deadlineExceeded('Core rules check timed out.', actor.requestId));
      }
      throwRpc(GrpcAppError.unavailable('Unable to verify calls feature policy.', actor.requestId));
    }
  }

  async getCallLimits(actor: ActorContext): Promise<CallLimits> {
    const deadline = new Date(Date.now() + grpcDeadlineMs);
    try {
      const response = await firstValueFrom(
        this.rulesClient.getEffectiveRules({ regionId: '', organizationId: '' }, this.buildMetadata(actor), { deadline }),
      );
      const entries = response.rules ?? [];
      const maxParticipantsEntry = entries.find(entry => entry.key === callsMaxParticipantsRuleKey);
      const maxDurationEntry = entries.find(entry => entry.key === callsMaxDurationRuleKey);
      return {
        maxParticipants: parsePositiveRuleInt(maxParticipantsEntry?.valueJson, defaultMaxParticipants),
        maxDurationSeconds: parsePositiveRuleInt(maxDurationEntry?.valueJson, defaultMaxDurationSeconds),
      };
    } catch (error) {
      const code = (error as { code?: number }).code;
      if (code === status.UNIMPLEMENTED || code === status.NOT_FOUND) {
        return {
          maxParticipants: defaultMaxParticipants,
          maxDurationSeconds: defaultMaxDurationSeconds,
        };
      }
      if (code === status.DEADLINE_EXCEEDED) {
        throwRpc(GrpcAppError.deadlineExceeded('Core effective rules lookup timed out.', actor.requestId));
      }
      throwRpc(GrpcAppError.unavailable('Unable to load call limits from rules service.', actor.requestId));
    }
  }
}
