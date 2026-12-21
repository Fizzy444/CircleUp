import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  ACTOR_ID_HEADER,
  ACTOR_ROLES_HEADER,
  GrpcAppError,
  GrpcStatusCode,
  REQUEST_ID_HEADER,
  applyActorMetadata,
  assertHasGroupRole,
  assertHasRole,
  extractBearerToken,
  isRetryableGrpcError,
  parseActorContext,
  requireActorContext,
  stripInternalHeaders,
  toGrpcErrorPayload,
  toSafeClientError,
} from '../src';
import { authenticateRequest, readCookieValue, verifyAccessToken } from '../src/auth';

const SECRET = 'a-very-strong-test-secret-with-at-least-32-bytes';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';
const ISSUER = 'circleup-core';
const AUDIENCE = 'circleup-api';

function signJwt(
  payload: Record<string, unknown>,
  options: { secret?: string; header?: Record<string, unknown> } = {},
): string {
  const header = Buffer.from(JSON.stringify(options.header ?? { alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', options.secret ?? SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

function validClaims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    sub: USER_ID,
    iss: ISSUER,
    aud: AUDIENCE,
    iat: now - 10,
    exp: now + 300,
    jti: 'jti-1234',
    roles: ['USER'],
    ...overrides,
  };
}

test('verifyAccessToken accepts valid HS256 token and normalizes claims', () => {
  const token = signJwt(validClaims({ sub: USER_ID.toUpperCase(), roles: ['USER', 'USER', 'ADMIN'] }));
  const claims = verifyAccessToken(token, { secret: SECRET, issuer: ISSUER, audience: AUDIENCE });
  assert.equal(claims.sub, USER_ID);
  assert.deepEqual(claims.roles, ['USER', 'ADMIN']);
});

test('verifyAccessToken rejects alg:none, wrong secret, wrong iss/aud, expired token, bad sub, bad roles', () => {
  const verifyOpts = { secret: SECRET, issuer: ISSUER, audience: AUDIENCE };
  const now = Math.floor(Date.now() / 1000);

  const cases = [
    signJwt(validClaims(), { header: { alg: 'none', typ: 'JWT' } }),
    signJwt(validClaims(), { secret: 'wrong-secret-value-at-least-32-bytes-long' }),
    signJwt(validClaims({ iss: 'other-issuer' })),
    signJwt(validClaims({ aud: 'other-audience' })),
    signJwt(validClaims({ exp: now - 1 })),
    signJwt(validClaims({ iat: now + 120 })),
    signJwt(validClaims({ jti: '' })),
    signJwt(validClaims({ sub: 'not-a-uuid' })),
    signJwt(validClaims({ roles: [] })),
    signJwt(validClaims({ roles: ['SUPERUSER'] })),
    'malformed.token',
  ];

  for (const token of cases) {
    assert.throws(
      () => verifyAccessToken(token, verifyOpts, REQUEST_ID),
      error => error instanceof GrpcAppError && error.code === GrpcStatusCode.UNAUTHENTICATED,
    );
  }
});

test('authenticateRequest strips spoofed internal headers and returns verified ActorContext', () => {
  const token = signJwt(validClaims({ roles: ['MODERATOR'] }));
  const headers = new Headers({
    authorization: `Bearer ${token}`,
    [ACTOR_ID_HEADER]: '99999999-9999-4999-8999-999999999999',
    [ACTOR_ROLES_HEADER]: 'ADMIN',
    [REQUEST_ID_HEADER]: REQUEST_ID,
  });

  const { actor } = authenticateRequest(headers, { secret: SECRET, issuer: ISSUER, audience: AUDIENCE });
  assert.equal(headers.get(ACTOR_ID_HEADER), null);
  assert.equal(headers.get(ACTOR_ROLES_HEADER), null);
  assert.deepEqual(actor, { userId: USER_ID, roles: ['MODERATOR'], requestId: REQUEST_ID });
});

test('metadata helpers validate, serialize, strip headers and enforce RBAC', () => {
  const headers = new Headers();
  const actor = { userId: USER_ID, roles: ['USER', 'ADMIN'] as ('USER' | 'ADMIN')[], requestId: REQUEST_ID };
  applyActorMetadata(headers, actor);
  assert.deepEqual(parseActorContext(headers), actor);
  assert.deepEqual(requireActorContext(headers), actor);

  assert.doesNotThrow(() => assertHasRole(actor, 'ADMIN'));
  assert.throws(
    () => assertHasRole({ ...actor, roles: ['USER'] }, 'ADMIN'),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.PERMISSION_DENIED,
  );
  assert.doesNotThrow(() => assertHasGroupRole('OWNER', ['OWNER', 'ADMIN'], REQUEST_ID));
  assert.throws(
    () => assertHasGroupRole('MEMBER', ['OWNER', 'ADMIN'], REQUEST_ID),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.PERMISSION_DENIED,
  );

  stripInternalHeaders(headers);
  assert.equal(parseActorContext(headers), null);
  assert.equal(extractBearerToken('Bearer abc.def.ghi'), 'abc.def.ghi');
  assert.equal(extractBearerToken('Basic abc'), null);
  assert.equal(readCookieValue('a=1; circleup_access=tok123; b=2', 'circleup_access'), 'tok123');
});

test('error helpers mask internal details and enforce idempotent UNAVAILABLE retries', () => {
  const safeInternal = toSafeClientError(new Error('db password leaked'), REQUEST_ID);
  assert.deepEqual(safeInternal, {
    code: GrpcStatusCode.INTERNAL,
    message: 'Service temporarily unavailable.',
    requestId: REQUEST_ID,
  });

  const safeValidation = toSafeClientError(GrpcAppError.invalidArgument('Email is required.', REQUEST_ID), REQUEST_ID);
  assert.deepEqual(safeValidation, {
    code: GrpcStatusCode.INVALID_ARGUMENT,
    message: 'Email is required.',
    requestId: REQUEST_ID,
  });

  const rpcPayload = toGrpcErrorPayload({ code: GrpcStatusCode.NOT_FOUND, details: 'Group not found.' });
  assert.deepEqual(rpcPayload, { code: GrpcStatusCode.NOT_FOUND, message: 'Group not found.' });

  assert.equal(isRetryableGrpcError(GrpcAppError.unavailable(), { idempotent: true }), true);
  assert.equal(isRetryableGrpcError(GrpcAppError.unavailable(), { idempotent: false }), false);
  assert.equal(isRetryableGrpcError(GrpcAppError.invalidArgument('bad'), { idempotent: true }), false);
});
