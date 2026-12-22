import 'dotenv/config';

function positiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`Invalid positive integer for ${name}: ${raw}`);
  }
  return value;
}

export const grpcAddress = process.env.GRPC_ADDRESS ?? '0.0.0.0:50054';
export const coreGrpcAddress = process.env.CORE_GRPC_ADDRESS ?? 'localhost:50051';
export const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
export const maxSharingDurationSeconds = positiveIntEnv('LOCATION_MAX_SHARING_SECONDS', 86400);
export const maxPinDurationSeconds = positiveIntEnv('LOCATION_MAX_PIN_SECONDS', 604800);
export const staleAfterSeconds = positiveIntEnv('LOCATION_STALE_AFTER_SECONDS', 120);
export const updateThrottleMs = positiveIntEnv('LOCATION_UPDATE_THROTTLE_MS', 2000);
export const expirySweepMs = positiveIntEnv('LOCATION_EXPIRY_SWEEP_MS', 30000);
export const grpcDeadlineMs = positiveIntEnv('LOCATION_GRPC_DEADLINE_MS', 3000);
export const locationFeatureRuleKey = process.env.LOCATION_FEATURE_RULE_KEY ?? 'features.location.enabled';
