import { Code, ConnectError, ConnectRouter, HandlerContext } from '@connectrpc/connect';
import { Metadata, status } from '@grpc/grpc-js';
import { ClientGrpc } from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';
import { firstValueFrom, Observable } from 'rxjs';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
import { LoginService } from '@circleup/generated/web/identity/v1/login_pb';
import { EmailVerificationService } from '@circleup/generated/web/identity/v1/verification_pb';
import { BrowserSessionService } from '@circleup/generated/web/gateway/v1/browser_session_pb';
import { HealthService, ServingStatus } from '@circleup/generated/web/common/v1/health_pb';

type Options = { deadline: Date };
type Rpc<I, O> = (input: I, metadata: Metadata, options: Options) => Observable<O>;
type Tokens = { accessToken: string; refreshToken: string; expiresIn: number; refreshExpiresIn?: number };
type Credentials = { email: string; password: string };
interface IdentityClient { registerUser: Rpc<{ email: string; password: string; dateOfBirth: string; regionId: string; organizationId?: string; displayName?: string }, { userId: string; displayName: string; accountStatus: string }> }
interface LoginClient { login: Rpc<Credentials, Tokens>; refreshSession: Rpc<{ refreshToken: string }, Tokens> }
interface VerificationClient { requestVerification: Rpc<{ email: string }, { accepted: boolean }>; verifyEmail: Rpc<{ token: string }, { userId: string; accountStatus: string }> }
interface HealthClient { check: Rpc<object, { service: string; status: number }> }

const accessCookie = 'circleup_access';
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
    const requestId = randomUUID();
    const metadata = new Metadata();
    metadata.set('x-request-id', requestId);
    ctx.responseHeader.set('x-request-id', requestId);
    ctx.responseHeader.set('cache-control', 'no-store');
    try {
      return await firstValueFrom(call(input, metadata, { deadline: new Date(Date.now() + timeout) }));
    } catch (error) {
      const rpc = error as { code?: number; details?: string };
      const code = rpc.code && rpc.code >= status.CANCELLED && rpc.code <= status.UNAUTHENTICATED ? rpc.code as Code : Code.Internal;
      const safeDetails = [Code.InvalidArgument, Code.AlreadyExists, Code.Unauthenticated, Code.PermissionDenied].includes(code);
      throw new ConnectError(safeDetails ? rpc.details ?? 'Request rejected.' : 'Service temporarily unavailable.', code, { 'x-request-id': requestId, 'cache-control': 'no-store' });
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
    router.service(IdentityService, { registerUser: (request, ctx) => relay({ email: request.email, password: request.password, dateOfBirth: request.dateOfBirth, regionId: request.regionId, organizationId: request.organizationId, displayName: request.displayName }, ctx, identity.registerUser) });
    router.service(EmailVerificationService, {
      requestVerification: (request, ctx) => relay({ email: request.email }, ctx, verification.requestVerification),
      verifyEmail: (request, ctx) => relay({ token: request.token }, ctx, verification.verifyEmail),
    });
    router.service(LoginService, {
      login: async (request, ctx) => relay({ email: request.email, password: request.password }, ctx, login.login),
      refreshSession: async (request, ctx) => {
        const tokens = await relay({ refreshToken: request.refreshToken }, ctx, login.refreshSession);
        return { ...tokens, refreshExpiresIn: tokens.refreshExpiresIn ?? 0 };
      },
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
    });
  };
}
