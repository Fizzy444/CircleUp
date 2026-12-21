export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

export function optionalEnv(name: string, fallback?: string): string | undefined {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') return fallback;
  return value.trim();
}

export function stringEnv(name: string, fallback: string): string {
  return optionalEnv(name, fallback) ?? fallback;
}

export function portEnv(name: string, fallback: number): number {
  const port = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid port: ${name}`);
  return port;
}

export function intEnv(
  name: string,
  fallback: number,
  options?: { min?: number; max?: number },
): number {
  const raw = process.env[name];
  const value = raw === undefined || raw.trim() === '' ? fallback : Number(raw.trim());
  if (!Number.isInteger(value)) {
    throw new Error(`Invalid integer environment variable: ${name}`);
  }
  if (options?.min !== undefined && value < options.min) {
    throw new Error(`Environment variable ${name} must be >= ${options.min}`);
  }
  if (options?.max !== undefined && value > options.max) {
    throw new Error(`Environment variable ${name} must be <= ${options.max}`);
  }
  return value;
}

export function booleanEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new Error(`Invalid boolean environment variable: ${name}`);
}

export function listEnv(name: string, fallback: readonly string[] = []): string[] {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return [...fallback];
  return raw
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

const HOST_PORT_PATTERN = /^(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9._-]+):(\d{1,5})$/;

export function grpcAddressEnv(name: string, fallback: string): string {
  const value = stringEnv(name, fallback);
  const match = HOST_PORT_PATTERN.exec(value);
  if (!match) {
    throw new Error(`Invalid gRPC address: ${name}`);
  }
  const port = Number(match[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid gRPC address port: ${name}`);
  }
  return value;
}

export function grpcDeadlineEnv(name = 'GRPC_DEADLINE_MS', fallback = 3000): number {
  return intEnv(name, fallback, { min: 100, max: 60_000 });
}

export const DEFAULT_SERVICE_PORTS = {
  gatewayHttp: 3000,
  gatewayGrpc: 50050,
  core: 50051,
  notifications: 50053,
  location: 50054,
  calls: 50055,
  expenses: 50056,
  media: 50057,
  events: 50058,
} as const;

export interface ServiceAddresses {
  core: string;
  notifications: string;
  location: string;
  calls: string;
  expenses: string;
  media: string;
  events: string;
}

export function getServiceAddresses(): ServiceAddresses {
  return {
    core: grpcAddressEnv('CORE_GRPC_ADDRESS', `localhost:${DEFAULT_SERVICE_PORTS.core}`),
    notifications: grpcAddressEnv('NOTIFICATIONS_GRPC_ADDRESS', `localhost:${DEFAULT_SERVICE_PORTS.notifications}`),
    location: grpcAddressEnv('LOCATION_GRPC_ADDRESS', `localhost:${DEFAULT_SERVICE_PORTS.location}`),
    calls: grpcAddressEnv('CALLS_GRPC_ADDRESS', `localhost:${DEFAULT_SERVICE_PORTS.calls}`),
    expenses: grpcAddressEnv('EXPENSES_GRPC_ADDRESS', `localhost:${DEFAULT_SERVICE_PORTS.expenses}`),
    media: grpcAddressEnv('MEDIA_GRPC_ADDRESS', `localhost:${DEFAULT_SERVICE_PORTS.media}`),
    events: grpcAddressEnv('EVENTS_GRPC_ADDRESS', `localhost:${DEFAULT_SERVICE_PORTS.events}`),
  };
}

export interface JwtConfig {
  secret: string;
  issuer: string;
  audience: string;
  accessTtlSeconds: number;
  clockToleranceSeconds: number;
}

export function getJwtConfig(options?: { requireSecret?: boolean }): JwtConfig {
  const requireSecret = options?.requireSecret ?? true;
  const secret = process.env.JWT_SECRET ?? '';
  if (requireSecret && Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must be set and at least 32 bytes long.');
  }
  return {
    secret,
    issuer: stringEnv('JWT_ISSUER', 'circleup-core'),
    audience: stringEnv('JWT_AUDIENCE', 'circleup-api'),
    accessTtlSeconds: intEnv('JWT_ACCESS_TTL_SECONDS', 15 * 60, { min: 60, max: 3600 }),
    clockToleranceSeconds: intEnv('JWT_CLOCK_TOLERANCE_SECONDS', 0, { min: 0, max: 60 }),
  };
}
