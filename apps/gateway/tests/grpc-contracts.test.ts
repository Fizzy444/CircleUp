import { PlacesService } from '@circleup/generated/web/admin/v1/places_pb';
import { PollsService } from '@circleup/generated/web/polls/v1/polls_pb';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { loadSync } from '@grpc/proto-loader';
import { loadPackageDefinition, type GrpcObject, type ServiceClientConstructor } from '@grpc/grpc-js';
import type { GenService } from '@bufbuild/protobuf/codegenv2';
import { DEFAULT_SERVICE_PORTS, getServiceAddresses } from '@circleup/config';
import { AdminService } from '@circleup/generated/web/admin/v1/admin_pb';
import { AdminDirectoryService } from '@circleup/generated/web/admin/v1/directory_pb';
import { AdminAuditDashboardService } from '@circleup/generated/web/admin/v1/audit_pb';
import { AdminIdentityGroupOpsService } from '@circleup/generated/web/admin/v1/admin_ops_pb';
import { ModerationQueueService } from '@circleup/generated/web/admin/v1/moderation_pb';
import { CallsService } from '@circleup/generated/web/calls/v1/calls_pb';
import { HealthService } from '@circleup/generated/web/common/v1/health_pb';
import { EventsService } from '@circleup/generated/web/events/v1/events_pb';
import { ExpensesService } from '@circleup/generated/web/expenses/v1/expenses_pb';
import { BrowserSessionService } from '@circleup/generated/web/gateway/v1/browser_session_pb';
import { GroupsService } from '@circleup/generated/web/groups/v1/groups_pb';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
import { LoginService } from '@circleup/generated/web/identity/v1/login_pb';
import { EmailVerificationService } from '@circleup/generated/web/identity/v1/verification_pb';
import { LocationService } from '@circleup/generated/web/location/v1/location_pb';
import { MediaService } from '@circleup/generated/web/media/v1/media_pb';
import { NotificationsService } from '@circleup/generated/web/notifications/v1/notifications_pb';
import { VerificationEmailService } from '@circleup/generated/web/notifications/v1/verification_email_pb';
import { RulesService } from '@circleup/generated/web/rules/v1/rules_pb';
import {
  ACTIVE_GATEWAY_PACKAGES,
  ALL_GATEWAY_PACKAGES,
  CALLS_GRPC,
  CORE_GRPC,
  EVENTS_GRPC,
  EXPENSES_GRPC,
  GATEWAY_SERVICE_DEFINITIONS,
  LOCATION_GRPC,
  MEDIA_GRPC,
  NOTIFICATIONS_GRPC,
  PROTO_ROOT,
  buildAllGatewayClientOptions,
  getGatewayServiceDefinition,
  isActiveGatewayGrpcPath,
  isKnownGatewayGrpcPath,
} from '../src/grpc-clients/service-registry';

function resolveGrpcService(root: GrpcObject, fullName: string): ServiceClientConstructor {
  const parts = fullName.split('.');
  let current: unknown = root;
  for (const part of parts) {
    assert.ok(current && typeof current === 'object' && part in current, `Missing proto symbol ${fullName} (at ${part})`);
    current = (current as Record<string, unknown>)[part];
  }
  assert.ok(typeof current === 'function' && 'service' in current, `${fullName} is not a gRPC service constructor`);
  return current as ServiceClientConstructor;
}

function getProtoMethodNames(ctor: ServiceClientConstructor): string[] {
  return Object.values(ctor.service)
    .map(def => def.path.split('/').pop() ?? '')
    .sort();
}

function getGeneratedMethodNames(service: GenService<Record<string, never>>): string[] {
  return service.methods.map(method => method.name).sort();
}

test('gateway registers all 7 backend domain services with unique tokens and default ports', () => {
  const keys = GATEWAY_SERVICE_DEFINITIONS.map(def => def.key).sort();
  assert.deepEqual(keys, ['calls', 'core', 'events', 'expenses', 'location', 'media', 'notifications']);

  const tokens = GATEWAY_SERVICE_DEFINITIONS.map(def => def.token);
  assert.equal(new Set(tokens).size, 7);
  assert.deepEqual(new Set(tokens), new Set([
    CORE_GRPC,
    NOTIFICATIONS_GRPC,
    LOCATION_GRPC,
    CALLS_GRPC,
    EXPENSES_GRPC,
    MEDIA_GRPC,
    EVENTS_GRPC,
  ]));

  const addresses = getServiceAddresses();
  const options = buildAllGatewayClientOptions(addresses);
  assert.equal(options.length, 7);
  assert.equal(addresses.core, `localhost:${DEFAULT_SERVICE_PORTS.core}`);
  assert.equal(addresses.notifications, `localhost:${DEFAULT_SERVICE_PORTS.notifications}`);
  assert.equal(addresses.location, `localhost:${DEFAULT_SERVICE_PORTS.location}`);
  assert.equal(addresses.calls, `localhost:${DEFAULT_SERVICE_PORTS.calls}`);
  assert.equal(addresses.expenses, `localhost:${DEFAULT_SERVICE_PORTS.expenses}`);
  assert.equal(addresses.media, `localhost:${DEFAULT_SERVICE_PORTS.media}`);
  assert.equal(addresses.events, `localhost:${DEFAULT_SERVICE_PORTS.events}`);

  for (const def of GATEWAY_SERVICE_DEFINITIONS) {
    assert.ok(def.packages.includes('common.v1'), `${def.key} must include common.v1 for health checks`);
    assert.ok(def.protoFiles.includes('common/v1/health.proto'), `${def.key} must load health.proto`);
    for (const file of def.protoFiles) {
      assert.equal(existsSync(resolve(PROTO_ROOT, file)), true, `Missing proto file: ${file}`);
    }
  }
  assert.equal(getGatewayServiceDefinition('core').token, CORE_GRPC);
});

test('all registered proto files load cleanly and match generated ConnectRPC descriptors', () => {
  const allProtoFiles = new Set<string>(['gateway/v1/browser_session.proto']);
  for (const def of GATEWAY_SERVICE_DEFINITIONS) {
    for (const file of def.protoFiles) {
      allProtoFiles.add(file);
    }
  }

  const packageDef = loadSync(
    [...allProtoFiles].map(file => resolve(PROTO_ROOT, file)),
    { includeDirs: [PROTO_ROOT] },
  );
  const loaded = loadPackageDefinition(packageDef);

  const generatedServices = [
    HealthService,
    IdentityService,
    LoginService,
    EmailVerificationService,
    BrowserSessionService,
    GroupsService,
    RulesService,
    AdminService,
    AdminDirectoryService,
    AdminAuditDashboardService,
    AdminIdentityGroupOpsService,
    ModerationQueueService,
    NotificationsService,
    VerificationEmailService,
    LocationService,
    CallsService,
    ExpensesService,
    MediaService,
    EventsService,
    PollsService,
    PlacesService,
  ];

  for (const generated of generatedServices) {
    const protoCtor = resolveGrpcService(loaded, generated.typeName);
    const protoMethods = getProtoMethodNames(protoCtor);
    const generatedMethods = getGeneratedMethodNames(generated as unknown as GenService<Record<string, never>>);
    assert.deepEqual(
      generatedMethods,
      protoMethods,
      `RPC mismatch between .proto and generated descriptor for ${generated.typeName}`,
    );
  }
});

test('gateway package route matchers allow only registered packages and buf policy stays strict', () => {
  assert.ok(ALL_GATEWAY_PACKAGES.includes('location.v1'));
  assert.ok(ALL_GATEWAY_PACKAGES.includes('notifications.v1'));
  assert.ok(ACTIVE_GATEWAY_PACKAGES.includes('identity.v1'));

  assert.equal(isActiveGatewayGrpcPath('/identity.v1.IdentityService/RegisterUser'), true);
  assert.equal(isActiveGatewayGrpcPath('/gateway.v1.BrowserSessionService/SignIn'), true);
  assert.equal(isActiveGatewayGrpcPath('/common.v1.HealthService/Check'), true);
  assert.equal(isActiveGatewayGrpcPath('/location.v1.LocationService/ListVisibleLocations'), true);
  assert.equal(isActiveGatewayGrpcPath('/calls.v1.CallsService/StartCall'), true);
  assert.equal(isActiveGatewayGrpcPath('/admin.v1.AdminDirectoryService/ListRegions'), true);
  assert.equal(isActiveGatewayGrpcPath('/identity.v2.IdentityService/RegisterUser'), false);

  assert.equal(isKnownGatewayGrpcPath('/location.v1.LocationService/GetGroupLocations'), true);
  assert.equal(isKnownGatewayGrpcPath('/calls.v1.CallsService/StartCall'), true);
  assert.equal(isKnownGatewayGrpcPath('/unknown.v1.EvilService/Call'), false);

  const bufYaml = readFileSync(resolve(PROTO_ROOT, '../../buf.yaml'), 'utf8');
  assert.match(bufYaml, /STANDARD/);
  assert.match(bufYaml, /FILE/);
});
