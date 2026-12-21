import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_SERVICE_PORTS,
  booleanEnv,
  getJwtConfig,
  getServiceAddresses,
  grpcAddressEnv,
  grpcDeadlineEnv,
  intEnv,
  listEnv,
  optionalEnv,
  portEnv,
  requiredEnv,
  stringEnv,
} from '../src';

function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    fn();
  } finally {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

test('basic env helpers parse valid values and reject invalid inputs', () => {
  withEnv(
    {
      TEST_REQ: 'present',
      TEST_OPT: '  trimmed  ',
      TEST_BOOL_T: 'true',
      TEST_BOOL_F: '0',
      TEST_BOOL_BAD: 'maybe',
      TEST_INT: '42',
      TEST_LIST: ' http://a , , http://b ',
      TEST_PORT: '8080',
    },
    () => {
      assert.equal(requiredEnv('TEST_REQ'), 'present');
      assert.equal(optionalEnv('TEST_OPT'), 'trimmed');
      assert.equal(stringEnv('MISSING_KEY', 'fallback'), 'fallback');
      assert.equal(booleanEnv('TEST_BOOL_T', false), true);
      assert.equal(booleanEnv('TEST_BOOL_F', true), false);
      assert.throws(() => booleanEnv('TEST_BOOL_BAD', false));
      assert.equal(intEnv('TEST_INT', 1, { min: 10, max: 100 }), 42);
      assert.throws(() => intEnv('TEST_INT', 1, { max: 10 }));
      assert.deepEqual(listEnv('TEST_LIST'), ['http://a', 'http://b']);
      assert.equal(portEnv('TEST_PORT', 3000), 8080);
    },
  );
});

test('grpc address, deadline, service addresses and jwt config follow repo defaults', () => {
  withEnv(
    {
      CORE_GRPC_ADDRESS: undefined,
      GRPC_DEADLINE_MS: undefined,
      JWT_SECRET: 's'.repeat(32),
      JWT_ISSUER: undefined,
      JWT_AUDIENCE: undefined,
    },
    () => {
      assert.equal(grpcAddressEnv('CORE_GRPC_ADDRESS', 'localhost:50051'), 'localhost:50051');
      assert.throws(() => grpcAddressEnv('BAD_ADDR', 'not-a-host-port'));
      assert.equal(grpcDeadlineEnv(), 3000);
      const addresses = getServiceAddresses();
      assert.equal(addresses.core, `localhost:${DEFAULT_SERVICE_PORTS.core}`);
      assert.equal(addresses.notifications, `localhost:${DEFAULT_SERVICE_PORTS.notifications}`);
      assert.equal(addresses.events, `localhost:${DEFAULT_SERVICE_PORTS.events}`);

      const jwt = getJwtConfig();
      assert.equal(jwt.issuer, 'circleup-core');
      assert.equal(jwt.audience, 'circleup-api');
      assert.equal(jwt.accessTtlSeconds, 900);
    },
  );

  withEnv({ JWT_SECRET: 'too-short' }, () => {
    assert.throws(() => getJwtConfig());
    assert.equal(getJwtConfig({ requireSecret: false }).secret, 'too-short');
  });
});
