import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Metadata } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import {
  type AccountRole,
  type ActorContext,
  assertHasRole,
  requireActorContext,
  toGrpcErrorPayload,
} from '@circleup/common';

export const PUBLIC_RPC_METADATA = 'circleup:public_rpc';
export const REQUIRED_ROLES_METADATA = 'circleup:required_roles';

/** Marks a gRPC controller or method as callable without authenticated actor metadata. */
export const PublicRpc = () => SetMetadata(PUBLIC_RPC_METADATA, true);

/** Requires the authenticated actor to hold at least one of the specified AccountRoles. */
export const Roles = (...roles: AccountRole[]) => SetMetadata(REQUIRED_ROLES_METADATA, roles);

const actorStore = new WeakMap<Metadata, ActorContext>();

export function getActorContext(metadata: Metadata): ActorContext {
  const cached = actorStore.get(metadata);
  if (cached) {
    return cached;
  }
  const actor = requireActorContext(metadata);
  actorStore.set(metadata, actor);
  return actor;
}

/** Parameter decorator exposing the verified ActorContext attached by GrpcAuthGuard. */
export const CurrentActor = createParamDecorator((_data: unknown, context: ExecutionContext): ActorContext => {
  const metadata = context.switchToRpc().getContext<Metadata>();
  try {
    return getActorContext(metadata);
  } catch (error) {
    throw new RpcException(toGrpcErrorPayload(error));
  }
});

/**
 * NestJS gRPC guard enforcing trusted Gateway-injected actor metadata (x-actor-id, x-actor-roles, x-request-id)
 * and declarative @Roles(...) RBAC policies across services.
 */
@Injectable()
export class GrpcAuthGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_RPC_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const metadata = context.switchToRpc().getContext<Metadata>();
    if (!metadata || typeof metadata.get !== 'function') {
      throw new RpcException({ code: 16, message: 'Authentication is required.' });
    }

    try {
      const actor = requireActorContext(metadata);
      const requiredRoles =
        this.reflector.getAllAndOverride<AccountRole[]>(REQUIRED_ROLES_METADATA, [
          context.getHandler(),
          context.getClass(),
        ]) ?? [];
      if (requiredRoles.length > 0) {
        assertHasRole(actor, ...requiredRoles);
      }
      actorStore.set(metadata, actor);
      return true;
    } catch (error) {
      throw new RpcException(toGrpcErrorPayload(error));
    }
  }
}
