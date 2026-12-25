import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { Code, ConnectError, createContextValues, type UnaryRequest, type UnaryResponse } from '@connectrpc/connect';
import { ACTOR_ID_HEADER, ACTOR_ROLES_HEADER, REQUEST_ID_HEADER } from '@circleup/common';
import { ACCESS_COOKIE_NAME, ACTOR_CONTEXT_KEY, createAuthInterceptor } from '../src/auth/auth-guard';

const SECRET = 'gateway-auth-guard-test-secret-32-bytes-minimum';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const ALLOWED_ORIGIN = 'http://localhost:3001';

function createToken(roles: string[] = ['USER']): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: USER_ID, iss: 'circleup-core', aud: 'circleup-api', iat: now - 5, exp: now + 300, jti: 'jti-1', roles }),
  ).toString('base64url');
  const sig = createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function makeRequest(serviceName: string, methodName: string, headers: Record<string, string> = {}) {
  return {
    stream: false,
    service: { typeName: serviceName },
    method: { name: methodName },
    header: new Headers(headers),
    contextValues: createContextValues(),
    requestMethod: 'POST',
    url: `http://localhost:3000/${serviceName}/${methodName}`,
    signal: new AbortController().signal,
    message: {},
  } as unknown as UnaryRequest;
}

const okNext = async (req: UnaryRequest) =>
  ({ stream: false, service: req.service, method: req.method, header: new Headers(), trailer: new Headers(), message: {} }) as unknown as UnaryResponse;

const interceptor = createAuthInterceptor({
  allowedOrigins: new Set([ALLOWED_ORIGIN]),
  getJwtOptions: () => ({ secret: SECRET, issuer: 'circleup-core', audience: 'circleup-api' }),
});

test('public RPC skips auth but still strips spoofed actor headers and sets x-request-id', async () => {
  for (const [svc, method] of [
    ['identity.v1.LoginService', 'Login'],
    ['identity.v1.LoginService', 'Logout'],
    ['identity.v1.EmailVerificationService', 'RequestPasswordReset'],
    ['identity.v1.EmailVerificationService', 'ResetPassword'],
    ['gateway.v1.BrowserSessionService', 'SignOut'],
  ]) {
    const req = makeRequest(svc, method, {
      [ACTOR_ID_HEADER]: '99999999-9999-4999-8999-999999999999',
      [ACTOR_ROLES_HEADER]: 'ADMIN',
    });
    const res = await interceptor(okNext as never)(req);
    assert.equal(req.header.get(ACTOR_ID_HEADER), null);
    assert.equal(req.header.get(ACTOR_ROLES_HEADER), null);
    assert.match(req.header.get(REQUEST_ID_HEADER) ?? '', /^[0-9a-f-]{36}$/i);
    assert.equal(res.header.get(REQUEST_ID_HEADER), req.header.get(REQUEST_ID_HEADER));
  }
});

test('protected RPC rejects missing credentials with Unauthenticated', async () => {
  const req = makeRequest('groups.v1.GroupService', 'GetGroup');
  await assert.rejects(
    async () => interceptor(okNext as never)(req),
    error => error instanceof ConnectError && error.code === Code.Unauthenticated,
  );
});

test('protected RPC authenticates Bearer JWT and injects verified ActorContext', async () => {
  const req = makeRequest('groups.v1.GroupService', 'GetGroup', {
    authorization: `Bearer ${createToken(['USER', 'ADMIN'])}`,
    [ACTOR_ID_HEADER]: '99999999-9999-4999-8999-999999999999',
  });
  await interceptor(okNext as never)(req);
  assert.equal(req.header.get(ACTOR_ID_HEADER), USER_ID);
  assert.equal(req.header.get(ACTOR_ROLES_HEADER), 'USER,ADMIN');
  assert.equal(req.contextValues.get(ACTOR_CONTEXT_KEY)?.userId, USER_ID);
});

test('protected RPC accepts access cookie only for allowed browser origins', async () => {
  const cookieHeader = `${ACCESS_COOKIE_NAME}=${createToken(['USER'])}`;
  const allowedReq = makeRequest('groups.v1.GroupService', 'GetGroup', {
    origin: ALLOWED_ORIGIN,
    cookie: cookieHeader,
  });
  await interceptor(okNext as never)(allowedReq);
  assert.equal(allowedReq.header.get(ACTOR_ID_HEADER), USER_ID);

  const disallowedReq = makeRequest('groups.v1.GroupService', 'GetGroup', {
    origin: 'https://evil.example',
    cookie: cookieHeader,
  });
  await assert.rejects(
    async () => interceptor(okNext as never)(disallowedReq),
    error => error instanceof ConnectError && error.code === Code.Unauthenticated,
  );
});

test('protected RPC fails closed with FailedPrecondition when JWT config throws', async () => {
  const broken = createAuthInterceptor({
    getJwtOptions: () => {
      throw new Error('missing secret');
    },
  });
  const req = makeRequest('groups.v1.GroupService', 'GetGroup', { authorization: `Bearer ${createToken()}` });
  await assert.rejects(
    async () => broken(okNext as never)(req),
    error => error instanceof ConnectError && error.code === Code.FailedPrecondition,
  );
});
