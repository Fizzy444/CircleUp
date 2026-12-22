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

export interface RedisConfig {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db: number;
  tls: boolean;
}

const REDIS_URL_PROTOCOLS = new Set(['redis:', 'rediss:']);

export function parseRedisUrl(rawUrl: string): RedisConfig {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid REDIS_URL format.');
  }
  if (!REDIS_URL_PROTOCOLS.has(parsed.protocol)) {
    throw new Error('REDIS_URL must use redis:// or rediss:// protocol.');
  }
  const host = parsed.hostname;
  if (!host) {
    throw new Error('REDIS_URL must include a hostname.');
  }
  const port = parsed.port ? Number(parsed.port) : 6379;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('REDIS_URL contains an invalid port.');
  }
  const dbPath = parsed.pathname.replace(/^\//, '');
  const db = dbPath === '' ? 0 : Number(dbPath);
  if (!Number.isInteger(db) || db < 0 || db > 15) {
    throw new Error('REDIS_URL database index must be an integer between 0 and 15.');
  }
  return {
    host,
    port,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db,
    tls: parsed.protocol === 'rediss:',
  };
}

export function getRedisConfig(): RedisConfig {
  const url = optionalEnv('REDIS_URL');
  if (url) {
    return parseRedisUrl(url);
  }
  return {
    host: stringEnv('REDIS_HOST', '127.0.0.1'),
    port: portEnv('REDIS_PORT', 6379),
    username: optionalEnv('REDIS_USERNAME'),
    password: optionalEnv('REDIS_PASSWORD'),
    db: intEnv('REDIS_DB', 0, { min: 0, max: 15 }),
    tls: booleanEnv('REDIS_TLS', false),
  };
}

export interface EventBusConfig {
  enabled: boolean;
  prefix: string;
  redis: RedisConfig;
  attempts: number;
  backoffDelayMs: number;
  concurrency: number;
  deduplicationTtlSeconds: number;
  inProgressLeaseSeconds: number;
}

const EVENT_PREFIX_PATTERN = /^[a-zA-Z0-9._-]+$/;

export function getEventBusConfig(): EventBusConfig {
  const prefix = stringEnv('EVENT_BUS_PREFIX', 'circleup-events');
  if (!EVENT_PREFIX_PATTERN.test(prefix)) {
    throw new Error('EVENT_BUS_PREFIX may only contain alphanumeric characters, dots, underscores, and hyphens.');
  }
  return {
    enabled: booleanEnv('EVENT_BUS_ENABLED', false),
    prefix,
    redis: getRedisConfig(),
    attempts: intEnv('EVENT_BUS_MAX_ATTEMPTS', 5, { min: 1, max: 20 }),
    backoffDelayMs: intEnv('EVENT_BUS_BACKOFF_DELAY_MS', 1000, { min: 100, max: 60_000 }),
    concurrency: intEnv('EVENT_BUS_CONCURRENCY', 5, { min: 1, max: 100 }),
    deduplicationTtlSeconds: intEnv('EVENT_BUS_DEDUP_TTL_SECONDS', 24 * 60 * 60, { min: 60, max: 30 * 24 * 60 * 60 }),
    inProgressLeaseSeconds: intEnv('EVENT_BUS_IN_PROGRESS_LEASE_SECONDS', 60, { min: 5, max: 3600 }),
  };
}
