import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Metadata, status } from '@grpc/grpc-js';
import { ClientGrpc, RpcException } from '@nestjs/microservices';
import { firstValueFrom, Observable } from 'rxjs';
import { grpcDeadlineMs, locationFeatureRuleKey } from '../config';
import { ActorContext, buildOutboundMetadata, CORE_GRPC, permissionDenied } from './location.types';

export interface MembershipInfo {
  membershipId: string;
  groupRole: string;
}

export interface CoreAuthorizationPort {
  getMembership(groupId: string, userId: string, actor: ActorContext): Promise<MembershipInfo>;
  assertMembership(groupId: string, actor: ActorContext): Promise<MembershipInfo>;
  assertLocationFeatureEnabled(actor: ActorContext): Promise<void>;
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
}

@Injectable()
export class CoreClientService implements OnModuleInit, CoreAuthorizationPort {
  private groupsClient!: GroupsGrpcClient;
  private rulesClient!: RulesGrpcClient;

  constructor(@Inject(CORE_GRPC) private readonly core: ClientGrpc) {}

  onModuleInit() {
    this.groupsClient = this.core.getService<GroupsGrpcClient>('GroupsService');
    this.rulesClient = this.core.getService<RulesGrpcClient>('RulesService');
  }

  async getMembership(groupId: string, userId: string, actor: ActorContext): Promise<MembershipInfo> {
    const metadata = buildOutboundMetadata(actor);
    const deadline = new Date(Date.now() + grpcDeadlineMs);
    try {
      return await firstValueFrom(this.groupsClient.getMembership({ groupId, userId }, metadata, { deadline }));
    } catch (error) {
      const code = (error as { code?: number }).code;
      if (code === status.NOT_FOUND || code === status.PERMISSION_DENIED) {
        permissionDenied('User is not a member of this group.');
      }
      if (code === status.UNAUTHENTICATED) {
        throw new RpcException({ code: status.UNAUTHENTICATED, message: 'Authentication failed.' });
      }
      if (code === status.UNIMPLEMENTED) {
        throw new RpcException({ code: status.UNIMPLEMENTED, message: 'Group membership service is not yet implemented.' });
      }
      if (code === status.DEADLINE_EXCEEDED) {
        throw new RpcException({ code: status.DEADLINE_EXCEEDED, message: 'Core membership lookup timed out.' });
      }
      throw new RpcException({ code: status.UNAVAILABLE, message: 'Unable to verify group membership.' });
    }
  }

  async assertMembership(groupId: string, actor: ActorContext): Promise<MembershipInfo> {
    return this.getMembership(groupId, actor.userId, actor);
  }

  async assertLocationFeatureEnabled(actor: ActorContext): Promise<void> {
    const metadata = buildOutboundMetadata(actor);
    const deadline = new Date(Date.now() + grpcDeadlineMs);
    try {
      const result = await firstValueFrom(
        this.rulesClient.checkRule(
          { key: locationFeatureRuleKey, regionId: '', organizationId: '', candidateJson: 'true' },
          metadata,
          { deadline },
        ),
      );
      if (!result.allowed) {
        permissionDenied('Location sharing is currently disabled by policy.');
      }
    } catch (error) {
      if (error instanceof RpcException) throw error;
      const code = (error as { code?: number }).code;
      if (code === status.PERMISSION_DENIED) {
        permissionDenied('Location sharing is currently disabled by policy.');
      }
      if (code === status.UNIMPLEMENTED) {
        throw new RpcException({ code: status.UNIMPLEMENTED, message: 'Rules evaluation service is not yet implemented.' });
      }
      if (code === status.DEADLINE_EXCEEDED) {
        throw new RpcException({ code: status.DEADLINE_EXCEEDED, message: 'Core rules check timed out.' });
      }
      throw new RpcException({ code: status.UNAVAILABLE, message: 'Unable to verify location feature policy.' });
    }
  }
}
