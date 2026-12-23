import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient, createRouterTransport, Code, ConnectError } from '@connectrpc/connect';
import type { Metadata } from '@grpc/grpc-js';
import { ClientProxyFactory, type ClientGrpc } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';
import { ACTOR_ID_HEADER, ACTOR_ROLES_HEADER, IDEMPOTENCY_KEY_HEADER, REQUEST_ID_HEADER } from '@circleup/common';
import { AdminService } from '@circleup/generated/web/admin/v1/admin_pb';
import { AdminDirectoryService } from '@circleup/generated/web/admin/v1/directory_pb';
import { AdminAuditDashboardService } from '@circleup/generated/web/admin/v1/audit_pb';
import { AdminIdentityGroupOpsService } from '@circleup/generated/web/admin/v1/admin_ops_pb';
import { ModerationQueueService } from '@circleup/generated/web/admin/v1/moderation_pb';
import { LocationService, SharingStatus } from '@circleup/generated/web/location/v1/location_pb';
import { createDomainRoutes } from '../src/grpc-clients/domain-routes';
import { createAuthInterceptor } from '../src/auth/auth-guard';
import { buildGatewayClientOptions, getGatewayServiceDefinition } from '../src/grpc-clients/service-registry';

const userId = '11111111-1111-4111-8111-111111111111';
const requestId = '22222222-2222-4222-8222-222222222222';
const headers = { [ACTOR_ID_HEADER]: userId, [ACTOR_ROLES_HEADER]: 'ADMIN', [REQUEST_ID_HEADER]: requestId, [IDEMPOTENCY_KEY_HEADER]: 'test-key' };

test('all admin and location methods mount against the actual Nest gRPC client definitions', () => {
  const core = ClientProxyFactory.create(buildGatewayClientOptions(getGatewayServiceDefinition('core'), 'localhost:50051'));
  const location = ClientProxyFactory.create(buildGatewayClientOptions(getGatewayServiceDefinition('location'), 'localhost:50054'));
  try {
    const adminRoutes = createDomainRoutes(core as unknown as ClientGrpc, 'core', [AdminService, AdminDirectoryService, AdminAuditDashboardService, ModerationQueueService, AdminIdentityGroupOpsService]);
    const locationRoutes = createDomainRoutes(location as unknown as ClientGrpc, 'location', [LocationService]);
    createRouterTransport(router => {
      adminRoutes(router);
      locationRoutes(router);
      assert.equal(router.handlers.length, 36);
    });
  } finally {
    core.close();
    location.close();
  }
});

test('admin and location routes preserve native protobuf values and trusted metadata', async () => {
  const calls: { service: string; method: string; input: object; metadata: Metadata }[] = [];
  const grpc = {
    getService: (service: string) => new Proxy({}, {
      get: (_, method: string) => (input: object, metadata: Metadata) => {
        calls.push({ service, method, input, metadata });
        if (method === 'updateRegion') return of({ region: { id: 'region', active: false, createdAt: { seconds: '1700000000', nanos: 12 } } });
        if (method === 'startSharing') return of({ sessionId: 'session', status: 1, expiresAt: { seconds: '1700000001', nanos: 42 } });
        if (method === 'listVisibleLocations') return of({ locations: [], pins: [{ pinId: 'pin', latitude: 1.5, longitude: -2.5, createdAt: { seconds: '1700000000' } }] });
        return throwError(() => new Error('private database information'));
      },
    }),
  } as unknown as ClientGrpc;
  const admin = createDomainRoutes(grpc, 'core', [AdminService, AdminDirectoryService, AdminAuditDashboardService, ModerationQueueService]);
  const location = createDomainRoutes(grpc, 'location', [LocationService]);
  const transport = createRouterTransport(router => { admin(router); location(router); });
  const directory = createClient(AdminDirectoryService, transport);
  const locationClient = createClient(LocationService, transport);

  const updated = await directory.updateRegion({ regionId: 'region', active: false }, { headers });
  assert.equal(updated.region?.active, false);
  assert.equal(updated.region?.createdAt?.seconds, 1700000000n);
  assert.equal((calls[0].input as { active?: boolean }).active, false);
  assert.equal('name' in calls[0].input, false);
  assert.equal(calls[0].service, 'AdminDirectoryService');
  assert.equal(calls[0].metadata.get(ACTOR_ID_HEADER)[0], userId);
  assert.equal(calls[0].metadata.get(REQUEST_ID_HEADER)[0], requestId);
  assert.equal(calls[0].metadata.get(IDEMPOTENCY_KEY_HEADER)[0], 'test-key');

  const started = await locationClient.startSharing({ groupId: 'group', expiresAt: { seconds: 1700000001n, nanos: 42 } }, { headers });
  assert.equal(started.status, SharingStatus.ACTIVE);
  assert.equal(started.expiresAt?.seconds, 1700000001n);
  assert.equal(String((calls[1].input as { expiresAt: { seconds: unknown } }).expiresAt.seconds), '1700000001');
  const visible = await locationClient.listVisibleLocations({ groupId: 'group', includePins: false }, { headers });
  assert.equal(visible.pins[0].createdAt?.seconds, 1700000000n);
  assert.equal((calls[2].input as { includePins?: boolean }).includePins, false);
  await assert.rejects(() => directory.listRegions({}, { headers }), error => error instanceof ConnectError && !error.message.includes('private database'));

  const protectedTransport = createRouterTransport(admin, { transport: { interceptors: [] }, router: { interceptors: [createAuthInterceptor({ getJwtOptions: () => ({ secret: 'test-secret', issuer: 'test', audience: 'test' }) })] } });
  await assert.rejects(() => createClient(AdminDirectoryService, protectedTransport).listRegions({}, { headers }), error => error instanceof ConnectError && error.code === Code.Unauthenticated);
});
