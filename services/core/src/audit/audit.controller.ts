import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, Payload } from '@nestjs/microservices';
import type { ActorContext } from '@circleup/common';
import { CurrentActor, Roles } from '../auth/grpc-auth.guard';
import { AuditService } from './audit.service';

@Roles('ADMIN', 'MODERATOR')
@Controller()
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  @GrpcMethod('AdminService', 'ListAuditLogs')
  listAuditLogs(input: { page?: { limit?: number; cursor?: string } }) {
    return this.audit.listAuditLogIds(input);
  }

  @GrpcMethod('AdminAuditDashboardService', 'QueryAuditLogs')
  queryAuditLogs(
    @Payload() input: {
      actorId?: unknown;
      action?: unknown;
      resourceType?: unknown;
      resourceId?: unknown;
      since?: unknown;
      until?: unknown;
      page?: { limit?: number; cursor?: string };
    },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.audit.queryAuditLogs(actor, input);
  }

  @GrpcMethod('AdminAuditDashboardService', 'GetDashboardSummary')
  getDashboardSummary() {
    return this.audit.getDashboardSummary();
  }

  @GrpcMethod('AdminAuditDashboardService', 'ListGroups')
  listGroups(
    @Payload() input: { ownerId?: unknown; page?: { limit?: number; cursor?: string } },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.audit.listGroups(actor, input);
  }

  @GrpcMethod('AdminAuditDashboardService', 'GetGroupOverview')
  getGroupOverview(@Payload() input: { groupId?: unknown }, @CurrentActor() actor: ActorContext) {
    return this.audit.getGroupOverview(actor, input);
  }
}
