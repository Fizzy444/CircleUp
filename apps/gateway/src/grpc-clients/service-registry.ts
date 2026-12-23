import { Transport, type ClientProviderOptions } from '@nestjs/microservices';
import { resolve } from 'node:path';
import { getServiceAddresses, type ServiceAddresses } from '@circleup/config';

export const CORE_GRPC = 'CORE_GRPC';
export const NOTIFICATIONS_GRPC = 'NOTIFICATIONS_GRPC';
export const LOCATION_GRPC = 'LOCATION_GRPC';
export const CALLS_GRPC = 'CALLS_GRPC';
export const EXPENSES_GRPC = 'EXPENSES_GRPC';
export const MEDIA_GRPC = 'MEDIA_GRPC';
export const EVENTS_GRPC = 'EVENTS_GRPC';

export type GatewayServiceKey = keyof ServiceAddresses;

export interface GatewayServiceDefinition {
  key: GatewayServiceKey;
  token: string;
  packages: readonly string[];
  protoFiles: readonly string[];
  publicPackages: readonly string[];
}

export const PROTO_ROOT = resolve(__dirname, '../../../../packages/proto');

export const GATEWAY_SERVICE_DEFINITIONS: readonly GatewayServiceDefinition[] = [
  {
    key: 'core',
    token: CORE_GRPC,
    packages: ['common.v1', 'identity.v1', 'groups.v1', 'rules.v1', 'admin.v1', 'guardian.v1'],
    protoFiles: [
      'common/v1/health.proto',
      'identity/v1/identity.proto',
      'identity/v1/login.proto',
      'identity/v1/verification.proto',
      'groups/v1/groups.proto',
      'rules/v1/rules.proto',
      'admin/v1/admin.proto',
      'admin/v1/places.proto',
      'admin/v1/directory.proto',
      'admin/v1/moderation.proto',
      'admin/v1/audit.proto',
      'admin/v1/admin_ops.proto',
      'guardian/v1/guardian.proto',
    ],
    publicPackages: ['common.v1', 'identity.v1', 'groups.v1', 'rules.v1', 'admin.v1', 'guardian.v1'],
  },
  {
    key: 'notifications',
    token: NOTIFICATIONS_GRPC,
    packages: ['common.v1', 'notifications.v1'],
    protoFiles: [
      'common/v1/health.proto',
      'notifications/v1/notifications.proto',
      'notifications/v1/verification_email.proto',
    ],
    publicPackages: ['notifications.v1'],
  },
  {
    key: 'location',
    token: LOCATION_GRPC,
    packages: ['common.v1', 'location.v1'],
    protoFiles: ['common/v1/health.proto', 'location/v1/location.proto'],
    publicPackages: ['location.v1'],
  },
  {
    key: 'calls',
    token: CALLS_GRPC,
    packages: ['common.v1', 'calls.v1'],
    protoFiles: ['common/v1/health.proto', 'calls/v1/calls.proto'],
    publicPackages: ['calls.v1'],
  },
  {
    key: 'expenses',
    token: EXPENSES_GRPC,
    packages: ['common.v1', 'expenses.v1'],
    protoFiles: ['common/v1/health.proto', 'expenses/v1/expenses.proto'],
    publicPackages: ['expenses.v1'],
  },
  {
    key: 'media',
    token: MEDIA_GRPC,
    packages: ['common.v1', 'media.v1'],
    protoFiles: ['common/v1/health.proto', 'media/v1/media.proto'],
    publicPackages: ['media.v1'],
  },
  {
    key: 'events',
    token: EVENTS_GRPC,
    packages: ['common.v1', 'events.v1', 'polls.v1'],
    protoFiles: ['common/v1/health.proto', 'events/v1/events.proto', 'polls/v1/polls.proto'],
    publicPackages: ['events.v1', 'polls.v1'],
  },
] as const;

export const ALL_GATEWAY_PACKAGES: readonly string[] = [
  'gateway.v1',
  ...new Set(GATEWAY_SERVICE_DEFINITIONS.flatMap(def => def.publicPackages)),
];

/**
 * Packages currently mounted on the ConnectRPC router in apps/gateway/src/main.ts.
 * Add a domain package here as its gateway route handler is implemented.
 */
export const ACTIVE_GATEWAY_PACKAGES: readonly string[] = [
  'identity.v1',
  'gateway.v1',
  'common.v1',
  'notifications.v1',
  'admin.v1',
  'location.v1',
  'calls.v1', 'guardian.v1',
  'groups.v1', 'rules.v1', 'expenses.v1', 'events.v1', 'polls.v1', 'media.v1',
];

function buildPackagePrefixPattern(packages: readonly string[]): RegExp {
  const escaped = packages.map(pkg => pkg.replace(/\./g, '\\.'));
  return new RegExp(`^\\/(?:${escaped.join('|')})\\.`);
}

const ALL_PACKAGES_PATTERN = buildPackagePrefixPattern(ALL_GATEWAY_PACKAGES);
const ACTIVE_PACKAGES_PATTERN = buildPackagePrefixPattern(ACTIVE_GATEWAY_PACKAGES);

export function isKnownGatewayGrpcPath(url: string | undefined): boolean {
  return typeof url === 'string' && ALL_PACKAGES_PATTERN.test(url);
}

export function isActiveGatewayGrpcPath(url: string | undefined): boolean {
  return typeof url === 'string' && ACTIVE_PACKAGES_PATTERN.test(url);
}

export function getGatewayServiceDefinition(key: GatewayServiceKey): GatewayServiceDefinition {
  const found = GATEWAY_SERVICE_DEFINITIONS.find(def => def.key === key);
  if (!found) {
    throw new Error(`Unknown gateway service definition: ${key}`);
  }
  return found;
}

export function buildGatewayClientOptions(
  definition: GatewayServiceDefinition,
  url: string,
  protoRoot = PROTO_ROOT,
): ClientProviderOptions {
  return {
    name: definition.token,
    transport: Transport.GRPC,
    options: {
      url,
      package: [...definition.packages],
      protoPath: definition.protoFiles.map(file => resolve(protoRoot, file)),
      loader: {
        includeDirs: [protoRoot],
      },
    },
  };
}

export function buildAllGatewayClientOptions(
  addresses: ServiceAddresses = getServiceAddresses(),
  protoRoot = PROTO_ROOT,
): ClientProviderOptions[] {
  return GATEWAY_SERVICE_DEFINITIONS.map(definition =>
    buildGatewayClientOptions(definition, addresses[definition.key], protoRoot),
  );
}
