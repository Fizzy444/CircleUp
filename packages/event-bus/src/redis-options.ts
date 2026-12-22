import type { ConnectionOptions } from 'bullmq';
import type { RedisConfig } from '@circleup/config';

/**
 * Converts a validated CircleUp RedisConfig into BullMQ ConnectionOptions.
 * BullMQ workers require `maxRetriesPerRequest: null` so blocking commands
 * never time out prematurely during transient reconnects.
 */
export function toBullMqConnection(config: RedisConfig): ConnectionOptions {
  return {
    host: config.host,
    port: config.port,
    ...(config.username ? { username: config.username } : {}),
    ...(config.password ? { password: config.password } : {}),
    db: config.db,
    ...(config.tls ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}
