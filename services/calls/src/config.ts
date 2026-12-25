import 'dotenv/config';
import { DEFAULT_SERVICE_PORTS, grpcAddressEnv, grpcDeadlineEnv, intEnv, optionalEnv, stringEnv } from '@circleup/config';

export const grpcAddress = grpcAddressEnv('GRPC_ADDRESS', `0.0.0.0:${DEFAULT_SERVICE_PORTS.calls}`);
export const coreGrpcAddress = grpcAddressEnv('CORE_GRPC_ADDRESS', `localhost:${DEFAULT_SERVICE_PORTS.core}`);
export const notificationsGrpcAddress = grpcAddressEnv(
  'NOTIFICATIONS_GRPC_ADDRESS',
  `localhost:${DEFAULT_SERVICE_PORTS.notifications}`,
);
export const redisUrl = stringEnv('REDIS_URL', 'redis://localhost:6379');
export const grpcDeadlineMs = grpcDeadlineEnv('GRPC_DEADLINE_MS', 3000);

export const livekitUrl = stringEnv('LIVEKIT_URL', 'ws://localhost:7880');
export const livekitApiUrl = stringEnv('LIVEKIT_API_URL', 'http://localhost:7880');
export const livekitApiKey = optionalEnv('LIVEKIT_API_KEY');
export const livekitApiSecret = optionalEnv('LIVEKIT_API_SECRET');

export const defaultMaxParticipants = intEnv('CALLS_DEFAULT_MAX_PARTICIPANTS', 8, { min: 2, max: 500 });
export const defaultMaxDurationSeconds = intEnv('CALLS_DEFAULT_MAX_DURATION_SECONDS', 3600, { min: 60, max: 86400 });
export const tokenTtlSeconds = intEnv('CALLS_TOKEN_TTL_SECONDS', 300, { min: 30, max: 3600 });
export const ringTimeoutSeconds = intEnv('CALLS_RING_TIMEOUT_SECONDS', 60, { min: 15, max: 600 });
export const lifecycleSweepMs = intEnv('CALLS_LIFECYCLE_SWEEP_MS', 15000, { min: 5000, max: 300000 });

export const callsFeatureRuleKey = stringEnv('CALLS_FEATURE_RULE_KEY', 'features.calls.enabled');
export const callsMaxParticipantsRuleKey = stringEnv('CALLS_MAX_PARTICIPANTS_RULE_KEY', 'calls.maxParticipants');
export const callsMaxDurationRuleKey = stringEnv('CALLS_MAX_DURATION_RULE_KEY', 'calls.maxDurationSeconds');
