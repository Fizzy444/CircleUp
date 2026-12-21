const { createClient, ConnectError } = require('../../../apps/gateway/node_modules/@connectrpc/connect');
const { createGrpcWebTransport } = require('../../../apps/web/node_modules/@connectrpc/connect-web');
const { createGrpcTransport } = require('../../../apps/gateway/node_modules/@connectrpc/connect-node');
const { IdentityService } = require('../../../packages/generated/dist/web/identity/v1/identity_pb');
const { EmailVerificationService } = require('../../../packages/generated/dist/web/identity/v1/verification_pb');
const { LoginService } = require('../../../packages/generated/dist/web/identity/v1/login_pb');
const { BrowserSessionService } = require('../../../packages/generated/dist/web/gateway/v1/browser_session_pb');
const { HealthService } = require('../../../packages/generated/dist/web/common/v1/health_pb');

const webTransport = createGrpcWebTransport({ baseUrl: 'http://127.0.0.1:53000' });
const identity = createClient(IdentityService, webTransport);
const verification = createClient(EmailVerificationService, webTransport);
const login = createClient(LoginService, webTransport);
const health = createClient(HealthService, webTransport);

async function call(action, payload) {
  const handlers = { register: identity.registerUser, login: login.login, refresh: login.refreshSession, 'request-verification': verification.requestVerification, 'verify-email': verification.verifyEmail };
  try {
    const body = await handlers[action](payload);
    const { $typeName, ...fields } = body;
    return { status: 0, body: fields };
  } catch (error) { const err = ConnectError.from(error); return { status: err.code, body: { message: err.rawMessage } }; }
}

async function ready() {
  for (let i=0;i<120;i++) {
    try { await health.check({}); return; } catch {}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw new Error('gRPC-Web Gateway not ready');
}

async function nativeHealth() {
  const transport = createGrpcTransport({ baseUrl: 'http://127.0.0.1:55050' });
  return createClient(HealthService, transport).check({});
}

async function nativeLogin(email, password) {
  const transport = createGrpcTransport({ baseUrl: 'http://127.0.0.1:55050' });
  return createClient(LoginService, transport).login({ email, password });
}

async function browserCall(action, payload, cookie, origin = 'http://localhost:3001') {
  let responseCookies = [];
  const transport = createGrpcWebTransport({ baseUrl: 'http://127.0.0.1:53000', fetch: async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('origin', origin);
    if (cookie) headers.set('cookie', cookie);
    const response = await fetch(input, { ...init, headers });
    responseCookies = response.headers.getSetCookie();
    return response;
  } });
  const client = createClient(BrowserSessionService, transport);
  try {
    const body = await client[action](payload);
    return { status: 0, body: { signedIn: body.signedIn }, cookies: responseCookies };
  } catch (error) { const err = ConnectError.from(error); return { status: err.code, body: { message: err.rawMessage }, cookies: responseCookies }; }
}
module.exports = { call, ready, browserCall, nativeHealth, nativeLogin };
