import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Reflector } from '@nestjs/core';
import { status } from '@grpc/grpc-js';
import { Metadata } from '@grpc/grpc-js';
import { ExecutionContext } from '@nestjs/common';
import {
  ACTOR_ID_HEADER,
  ACTOR_ROLES_HEADER,
  GrpcAppError,
  GrpcStatusCode,
  REQUEST_ID_HEADER,
  type ActorContext,
} from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { ActiveAccountService } from '../src/auth/active-account.service';
import {
  GrpcAuthGuard,
  PUBLIC_RPC_METADATA,
  REQUIRED_ROLES_METADATA,
} from '../src/auth/grpc-auth.guard';
import { UsersService } from '../src/users/users.service';
import { HealthController } from '../src/health.controller';
import { AuthController } from '../src/auth/auth.controller';
import { VerificationController } from '../src/auth/email-verification/verification.controller';
import { LoginController } from '../src/auth/login/login.controller';
import { UsersController } from '../src/users/users.controller';
import { GroupsController } from '../src/groups/groups.controller';
import { InvitationsController } from '../src/invitations/invitations.controller';
import { RulesController } from '../src/rules/rules.controller';
import { AdminController } from '../src/admin/admin.controller';
import { ModerationController } from '../src/moderation/moderation.controller';
import { AuditController } from '../src/audit/audit.controller';
import { RpcException } from '@nestjs/microservices';

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '33333333-3333-4333-8333-333333333333';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';

function makeActor(roles: ActorContext['roles'] = ['USER'], userId = ACTOR_ID): ActorContext {
  return { userId, roles, requestId: REQUEST_ID };
}

function makeRpcContext(
  cls: new (...args: never[]) => object,
  handlerName: string,
  headers: Record<string, string> = {},
): ExecutionContext {
  const metadata = new Metadata();
  for (const [k, v] of Object.entries(headers)) {
    metadata.set(k, v);
  }
  const proto = cls.prototype as Record<string, unknown>;
  return {
    getClass: () => cls,
    getHandler: () => proto[handlerName],
    switchToRpc: () => ({ getContext: () => metadata }),
  } as unknown as ExecutionContext;
}

function rpcCode(error: unknown, expected: number): boolean {
  return error instanceof RpcException && (error.getError() as { code: number }).code === expected;
}

test('ActiveAccountService requires ACTIVE user and valid non-revoked session', async () => {
  const activeDb = {
    user: { findUnique: async () => ({ id: ACTOR_ID, role: 'USER', status: 'ACTIVE' }) },
    userSession: { findFirst: async () => ({ id: 'session-1' }) },
    $disconnect: async () => undefined,
  } as unknown as PrismaClient;

  const user = await new ActiveAccountService(activeDb).assertActive(ACTOR_ID, { requestId: REQUEST_ID });
  assert.equal(user.status, 'ACTIVE');

  const suspendedDb = {
    user: { findUnique: async () => ({ id: ACTOR_ID, role: 'USER', status: 'SUSPENDED' }) },
    userSession: { findFirst: async () => ({ id: 'session-1' }) },
    $disconnect: async () => undefined,
  } as unknown as PrismaClient;

  await assert.rejects(
    new ActiveAccountService(suspendedDb).assertActive(ACTOR_ID, { requestId: REQUEST_ID }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.UNAUTHENTICATED,
  );

  const revokedDb = {
    user: { findUnique: async () => ({ id: ACTOR_ID, role: 'USER', status: 'ACTIVE' }) },
    userSession: { findFirst: async () => null },
    $disconnect: async () => undefined,
  } as unknown as PrismaClient;

  await assert.rejects(
    new ActiveAccountService(revokedDb).assertActive(ACTOR_ID, { requestId: REQUEST_ID }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.UNAUTHENTICATED,
  );

  const serviceNoSession = await new ActiveAccountService(revokedDb).assertActive(ACTOR_ID, {
    requestId: REQUEST_ID,
    requireActiveSession: false,
  });
  assert.equal(serviceNoSession.id, ACTOR_ID);
});

test('UsersService.getUser enforces self or privileged access and validates inputs', async () => {
  const records = new Map<string, { id: string; status: string; profile: { displayName: string } }>([
    [ACTOR_ID, { id: ACTOR_ID, status: 'ACTIVE', profile: { displayName: 'Alice' } }],
    [OTHER_ID, { id: OTHER_ID, status: 'ACTIVE', profile: { displayName: 'Bob' } }],
  ]);

  const db = {
    user: { findUnique: async ({ where }: { where: { id: string } }) => records.get(where.id) ?? null },
  } as unknown as PrismaClient;
  const activeAccount = { assertActive: async () => ({ id: ACTOR_ID, role: 'USER', status: 'ACTIVE' }) } as unknown as ActiveAccountService;
  const service = new UsersService(db, activeAccount);

  const self = await service.getUser({ userId: ACTOR_ID }, makeActor(['USER']));
  assert.deepEqual(self, { userId: ACTOR_ID, displayName: 'Alice', accountStatus: 'ACTIVE' });

  await assert.rejects(
    service.getUser({ userId: 'not-a-uuid' }, makeActor(['USER'])),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );

  await assert.rejects(
    service.getUser({ userId: OTHER_ID }, makeActor(['USER'])),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.PERMISSION_DENIED,
  );

  const asAdmin = await service.getUser({ userId: OTHER_ID }, makeActor(['ADMIN']));
  assert.deepEqual(asAdmin, { userId: OTHER_ID, displayName: 'Bob', accountStatus: 'ACTIVE' });

  const asMod = await service.getUser({ userId: OTHER_ID }, makeActor(['MODERATOR']));
  assert.deepEqual(asMod, { userId: OTHER_ID, displayName: 'Bob', accountStatus: 'ACTIVE' });

  await assert.rejects(
    service.getUser({ userId: '44444444-4444-4444-8444-444444444444' }, makeActor(['ADMIN'])),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.NOT_FOUND,
  );
});

test('Core controller guard metadata protects all non-public RPCs and enforces role rules', () => {
  const reflector = new Reflector();
  const guard = new GrpcAuthGuard(reflector);

  const publicEndpoints: Array<[new (...args: never[]) => object, string]> = [
    [HealthController, 'check'],
    [AuthController, 'register'],
    [VerificationController, 'request'],
    [VerificationController, 'verify'],
    [VerificationController, 'requestPasswordReset'],
    [VerificationController, 'resetPassword'],
    [LoginController, 'login'],
    [LoginController, 'refresh'],
    [LoginController, 'logout'],
  ];
  for (const [cls, method] of publicEndpoints) {
    assert.equal(guard.canActivate(makeRpcContext(cls, method)), true, `${cls.name}.${method} should be public`);
    assert.equal(
      reflector.getAllAndOverride<boolean>(PUBLIC_RPC_METADATA, [
        (cls.prototype as Record<string, unknown>)[method] as (...args: unknown[]) => unknown,
        cls,
      ]),
      true,
    );
  }

  const protectedEndpoints: Array<[new (...args: never[]) => object, string]> = [
    [UsersController, 'getUser'],
    [UsersController, 'getMe'],
    [UsersController, 'updateProfile'],
    [GroupsController, 'getMembership'],
    [GroupsController, 'createGroup'],
    [GroupsController, 'listMessages'],
    [GroupsController, 'sendMessage'],
    [GroupsController, 'editMessage'],
    [GroupsController, 'deleteMessage'],
    [GroupsController, 'sendFriendRequest'],
    [GroupsController, 'respondFriendRequest'],
    [GroupsController, 'cancelFriendRequest'],
    [GroupsController, 'listSocialOverview'],
    [GroupsController, 'listDirectMessages'],
    [GroupsController, 'sendDirectMessage'],
    [InvitationsController, 'inviteMember'],
    [RulesController, 'getEffectiveRules'],
    [RulesController, 'checkRule'],
    [RulesController, 'updateRule'],
    [AdminController, 'submitReport'],
    [ModerationController, 'moderateReport'],
    [AuditController, 'listAuditLogs'],
  ];
  for (const [cls, method] of protectedEndpoints) {
    assert.throws(
      () => guard.canActivate(makeRpcContext(cls, method)),
      error => rpcCode(error, status.UNAUTHENTICATED),
      `${cls.name}.${method} must reject unauthenticated calls`,
    );
  }

  const userHeaders = {
    [ACTOR_ID_HEADER]: ACTOR_ID,
    [ACTOR_ROLES_HEADER]: 'USER',
    [REQUEST_ID_HEADER]: REQUEST_ID,
  };
  const modHeaders = {
    [ACTOR_ID_HEADER]: ACTOR_ID,
    [ACTOR_ROLES_HEADER]: 'MODERATOR',
    [REQUEST_ID_HEADER]: REQUEST_ID,
  };
  const adminHeaders = {
    [ACTOR_ID_HEADER]: ACTOR_ID,
    [ACTOR_ROLES_HEADER]: 'ADMIN',
    [REQUEST_ID_HEADER]: REQUEST_ID,
  };

  // UpdateRule requires ADMIN only
  assert.throws(
    () => guard.canActivate(makeRpcContext(RulesController, 'updateRule', userHeaders)),
    error => rpcCode(error, status.PERMISSION_DENIED),
  );
  assert.throws(
    () => guard.canActivate(makeRpcContext(RulesController, 'updateRule', modHeaders)),
    error => rpcCode(error, status.PERMISSION_DENIED),
  );
  assert.equal(guard.canActivate(makeRpcContext(RulesController, 'updateRule', adminHeaders)), true);

  // Moderation & Audit allow ADMIN or MODERATOR, deny USER
  for (const [cls, method] of [
    [ModerationController, 'moderateReport'],
    [AuditController, 'listAuditLogs'],
  ] as Array<[new (...args: never[]) => object, string]>) {
    assert.throws(
      () => guard.canActivate(makeRpcContext(cls, method, userHeaders)),
      error => rpcCode(error, status.PERMISSION_DENIED),
    );
    assert.equal(guard.canActivate(makeRpcContext(cls, method, modHeaders)), true);
    assert.equal(guard.canActivate(makeRpcContext(cls, method, adminHeaders)), true);
    assert.deepEqual(
      reflector.getAllAndOverride<string[]>(REQUIRED_ROLES_METADATA, [
        (cls.prototype as Record<string, unknown>)[method] as (...args: unknown[]) => unknown,
        cls,
      ]),
      ['ADMIN', 'MODERATOR'],
    );
  }
});
