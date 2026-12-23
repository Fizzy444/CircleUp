import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, Payload } from '@nestjs/microservices';
import type { ActorContext } from '@circleup/common';
import { CurrentActor, Roles } from '../auth/grpc-auth.guard';
import { AdminDirectoryService } from './directory.service';

@Roles('ADMIN', 'MODERATOR')
@Controller()
export class AdminDirectoryController {
  constructor(@Inject(AdminDirectoryService) private readonly directory: AdminDirectoryService) {}

  @GrpcMethod('AdminDirectoryService', 'ListRegions')
  listRegions(input: { includeInactive?: boolean; page?: { limit?: number; cursor?: string } }) {
    return this.directory.listRegions(input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminDirectoryService', 'CreateRegion')
  createRegion(@Payload() input: { code?: unknown; name?: unknown }, @CurrentActor() actor: ActorContext) {
    return this.directory.createRegion(actor, input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminDirectoryService', 'UpdateRegion')
  updateRegion(
    @Payload() input: { regionId?: unknown; name?: unknown; active?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.directory.updateRegion(actor, input);
  }

  @GrpcMethod('AdminDirectoryService', 'ListOrganizations')
  listOrganizations(
    @Payload() input: { regionId?: unknown; includeInactive?: boolean; page?: { limit?: number; cursor?: string } },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.directory.listOrganizations(actor, input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminDirectoryService', 'CreateOrganization')
  createOrganization(
    @Payload() input: { regionId?: unknown; code?: unknown; name?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.directory.createOrganization(actor, input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminDirectoryService', 'UpdateOrganization')
  updateOrganization(
    @Payload() input: { organizationId?: unknown; name?: unknown; active?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.directory.updateOrganization(actor, input);
  }

  @GrpcMethod('AdminDirectoryService', 'ListAdminUsers')
  listAdminUsers(
    @Payload() input: { role?: unknown; status?: unknown; page?: { limit?: number; cursor?: string } },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.directory.listAdminUsers(actor, input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminDirectoryService', 'UpdateUserRole')
  updateUserRole(
    @Payload() input: { userId?: unknown; role?: unknown; reason?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.directory.updateUserRole(actor, input);
  }

  @Roles('ADMIN')
  @GrpcMethod('AdminDirectoryService', 'UpdateUserStatus')
  updateUserStatus(
    @Payload() input: { userId?: unknown; status?: unknown; reason?: unknown },
    @CurrentActor() actor: ActorContext,
  ) {
    return this.directory.updateUserStatus(actor, input);
  }
}
