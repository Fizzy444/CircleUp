import { Code, ConnectError, ConnectRouter, HandlerContext } from '@connectrpc/connect';
import { Metadata } from '@grpc/grpc-js';
import { ClientGrpc } from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';
import { firstValueFrom, Observable } from 'rxjs';
import {
  IDEMPOTENCY_KEY_HEADER,
  REQUEST_ID_HEADER,
  applyActorMetadata,
  parseActorContext,
  readIdempotencyKey,
  readRequestId,
  toSafeClientError,
} from '@circleup/common';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
import { LoginService } from '@circleup/generated/web/identity/v1/login_pb';
import { EmailVerificationService } from '@circleup/generated/web/identity/v1/verification_pb';
import { BrowserSessionService } from '@circleup/generated/web/gateway/v1/browser_session_pb';
import { HealthService, ServingStatus } from '@circleup/generated/web/common/v1/health_pb';
import { ACCESS_COOKIE_NAME } from './auth-guard';

type Options = { deadline: Date };
type Rpc<I, O> = (input: I, metadata: Metadata, options: Options) => Observable<O>;
type Tokens = { accessToken: string; refreshToken: string; expiresIn: number; refreshExpiresIn?: number };
type Credentials = { email: string; password: string };
type RawTimestamp = { seconds?: string | number; nanos?: number };
interface IdentityClient {
  registerUser: Rpc<{ email: string; password: string; dateOfBirth: string; regionId: string; organizationId?: string; displayName?: string }, { userId: string; displayName: string; accountStatus: string }>;
  getUser: Rpc<{ userId: string }, { userId: string; displayName: string; accountStatus: string }>;
  getMe: Rpc<object, { userId: string; email: string; displayName: string; avatarKey?: string; accountStatus: string; accountRole: string; dateOfBirth: string; regionId?: string; organizationId?: string; createdAt?: RawTimestamp }>;
  updateProfile: Rpc<{ displayName?: string; avatarKey?: string; clearAvatar?: boolean }, { userId: string; displayName: string; avatarKey?: string; updatedAt?: RawTimestamp }>;
}
function toProtoTimestamp(ts?: RawTimestamp) {
  return ts ? { seconds: BigInt(ts.seconds ?? 0), nanos: Number(ts.nanos ?? 0) } : undefined;
}
interface LoginClient {
  login: Rpc<Credentials, Tokens>;
  refreshSession: Rpc<{ refreshToken: string }, Tokens>;
  logout: Rpc<{ refreshToken: string }, { revoked: boolean }>;
}
interface VerificationClient {
  requestVerification: Rpc<{ email: string }, { accepted: boolean }>;
  verifyEmail: Rpc<{ token: string }, { userId: string; accountStatus: string }>;
  requestPasswordReset: Rpc<{ email: string }, { accepted: boolean }>;
  resetPassword: Rpc<{ token: string; newPassword: string }, { reset: boolean }>;
}
interface HealthClient { check: Rpc<object, { service: string; status: number }> }

const accessCookie = ACCESS_COOKIE_NAME;
const refreshCookie = 'circleup_refresh';
const cookieOptions = () => `Path=/; HttpOnly; SameSite=Lax${process.env.AUTH_COOKIE_SECURE === 'false' || process.env.NODE_ENV !== 'production' ? '' : '; Secure'}`;
function setCookies(headers: Headers, tokens?: Tokens) {
  headers.append('Set-Cookie', `${accessCookie}=${tokens?.accessToken ?? ''}; Max-Age=${tokens?.expiresIn ?? 0}; ${cookieOptions()}`);
  headers.append('Set-Cookie', `${refreshCookie}=${tokens?.refreshToken ?? ''}; Max-Age=${tokens ? tokens.refreshExpiresIn ?? 30 * 24 * 60 * 60 : 0}; ${cookieOptions()}`);
}
function readCookie(header: string | null, name: string) {
  const match = header?.split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`));
  return match?.slice(name.length + 1);
}

export function createAuthRoutes(core: ClientGrpc, allowedOrigins: Set<string>) {
  const identity = core.getService<IdentityClient>('IdentityService');
  const login = core.getService<LoginClient>('LoginService');
  const verification = core.getService<VerificationClient>('EmailVerificationService');
  const health = core.getService<HealthClient>('HealthService');

  async function relay<I, O>(input: I, ctx: HandlerContext, call: Rpc<I, O>, timeout = 15000): Promise<O> {
    const requestId = readRequestId(ctx.requestHeader) ?? randomUUID();
    const metadata = new Metadata();
    metadata.set(REQUEST_ID_HEADER, requestId);
    const actor = parseActorContext(ctx.requestHeader, requestId);
    if (actor) {
      applyActorMetadata(metadata, actor);
    }
    const idempotencyKey = readIdempotencyKey(ctx.requestHeader);
    if (idempotencyKey) {
      metadata.set(IDEMPOTENCY_KEY_HEADER, idempotencyKey);
    }
    ctx.responseHeader.set(REQUEST_ID_HEADER, requestId);
    ctx.responseHeader.set('cache-control', 'no-store');
    try {
      return await firstValueFrom(call(input, metadata, { deadline: new Date(Date.now() + timeout) }));
    } catch (error) {
      const safe = toSafeClientError(error, requestId);
      throw new ConnectError(safe.message, safe.code as Code, { [REQUEST_ID_HEADER]: requestId, 'cache-control': 'no-store' });
    }
  }

  function browserOnly(ctx: HandlerContext) {
    const origin = ctx.requestHeader.get('origin');
    if (!origin || !allowedOrigins.has(origin)) throw new ConnectError('Invalid browser origin.', Code.PermissionDenied);
  }

  return (router: ConnectRouter) => {
    router.service(HealthService, { check: async (_, ctx) => {
      const result = await relay({}, ctx, health.check, 3000);
      return { service: result.service, status: result.status as ServingStatus };
    } });
    router.service(IdentityService, {
      registerUser: (request, ctx) => relay({ email: request.email, password: request.password, dateOfBirth: request.dateOfBirth, regionId: request.regionId, organizationId: request.organizationId, displayName: request.displayName }, ctx, identity.registerUser),
      getUser: (request, ctx) => relay({ userId: request.userId }, ctx, identity.getUser),
      getMe: async (_, ctx) => {
        const me = await relay({}, ctx, identity.getMe);
        return { ...me, createdAt: toProtoTimestamp(me.createdAt) };
      },
      updateProfile: async (request, ctx) => {
        const updated = await relay({ displayName: request.displayName, avatarKey: request.avatarKey, clearAvatar: request.clearAvatar }, ctx, identity.updateProfile);
        return { ...updated, updatedAt: toProtoTimestamp(updated.updatedAt) };
      },
    });
    router.service(EmailVerificationService, {
      requestVerification: (request, ctx) => relay({ email: request.email }, ctx, verification.requestVerification),
      verifyEmail: (request, ctx) => relay({ token: request.token }, ctx, verification.verifyEmail),
      requestPasswordReset: (request, ctx) => relay({ email: request.email }, ctx, verification.requestPasswordReset),
      resetPassword: (request, ctx) => relay({ token: request.token, newPassword: request.newPassword }, ctx, verification.resetPassword),
    });
    router.service(LoginService, {
      login: async (request, ctx) => relay({ email: request.email, password: request.password }, ctx, login.login),
      refreshSession: async (request, ctx) => {
        const tokens = await relay({ refreshToken: request.refreshToken }, ctx, login.refreshSession);
        return { ...tokens, refreshExpiresIn: tokens.refreshExpiresIn ?? 0 };
      },
      logout: async (request, ctx) => relay({ refreshToken: request.refreshToken }, ctx, login.logout),
    });
    router.service(BrowserSessionService, {
      signIn: async (request, ctx) => {
        browserOnly(ctx);
        const tokens = await relay({ email: request.email, password: request.password }, ctx, login.login);
        setCookies(ctx.responseHeader, tokens);
        return { signedIn: true };
      },
      renew: async (_, ctx) => {
        browserOnly(ctx);
        const refreshToken = readCookie(ctx.requestHeader.get('cookie'), refreshCookie);
        try {
          if (!refreshToken) throw new ConnectError('Your session has expired. Sign in again.', Code.Unauthenticated);
          const tokens = await relay({ refreshToken }, ctx, login.refreshSession);
          setCookies(ctx.responseHeader, tokens);
          return { signedIn: true };
        } catch (error) {
          // gRPC-Web errors carry metadata in trailers, which cannot clear browser cookies.
          if (error instanceof ConnectError && error.code === Code.Unauthenticated) {
            setCookies(ctx.responseHeader);
            ctx.responseHeader.set('cache-control', 'no-store');
            return { signedIn: false };
          }
          throw error;
        }
      },
      signOut: async (_, ctx) => {
        browserOnly(ctx);
        const refreshToken = readCookie(ctx.requestHeader.get('cookie'), refreshCookie);
        if (refreshToken) {
          await relay({ refreshToken }, ctx, login.logout);
        }
        setCookies(ctx.responseHeader);
        ctx.responseHeader.set('cache-control', 'no-store');
        return { signedOut: true };
      },
    });
  };
}
