import {
  Code,
  ConnectError,
  type Interceptor,
  createContextKey,
} from '@connectrpc/connect';
import {
  type ActorContext,
  REQUEST_ID_HEADER,
  applyActorMetadata,
  stripInternalHeaders,
  toSafeClientError,
} from '@circleup/common';
import {
  type JwtVerifyOptions,
  authenticateRequest,
  readCookieValue,
  resolveRequestId,
} from '@circleup/common/auth';
import { getJwtConfig } from '@circleup/config';

export const ACTOR_CONTEXT_KEY = createContextKey<ActorContext | undefined>(undefined);
export const REQUEST_ID_CONTEXT_KEY = createContextKey<string | undefined>(undefined);

export const ACCESS_COOKIE_NAME = 'circleup_access';

export const DEFAULT_PUBLIC_RPCS: ReadonlySet<string> = new Set([
  'common.v1.HealthService/Check',
  'identity.v1.IdentityService/RegisterUser',
  'identity.v1.EmailVerificationService/RequestVerification',
  'identity.v1.EmailVerificationService/VerifyEmail',
  'identity.v1.EmailVerificationService/RequestPasswordReset',
  'identity.v1.EmailVerificationService/ResetPassword',
  'identity.v1.LoginService/Login',
  'identity.v1.LoginService/RefreshSession',
  'identity.v1.LoginService/Logout',
  'gateway.v1.BrowserSessionService/SignIn',
  'gateway.v1.BrowserSessionService/Renew',
  'gateway.v1.BrowserSessionService/SignOut',
]);

export interface AuthInterceptorOptions {
  allowedOrigins?: ReadonlySet<string>;
  publicRpcs?: ReadonlySet<string>;
  getJwtOptions?: () => JwtVerifyOptions;
}

function defaultJwtOptions(): JwtVerifyOptions {
  const cfg = getJwtConfig({ requireSecret: true });
  return {
    secret: cfg.secret,
    issuer: cfg.issuer,
    audience: cfg.audience,
    clockToleranceSeconds: cfg.clockToleranceSeconds,
  };
}

function toConnectError(error: unknown, requestId: string): ConnectError {
  if (error instanceof ConnectError) {
    return error;
  }
  const safe = toSafeClientError(error, requestId);
  return new ConnectError(safe.message, safe.code as Code, {
    [REQUEST_ID_HEADER]: requestId,
    'cache-control': 'no-store',
  });
}

/**
 * ConnectRPC server interceptor implementing the CircleUp gateway authentication boundary:
 * 1. Normalizes or generates x-request-id.
 * 2. Strips any external x-actor-id / x-actor-roles headers to prevent spoofing.
 * 3. Allows explicitly public RPCs without credentials.
 * 4. Verifies Bearer JWT (or browser access cookie for allowed origins) on protected RPCs,
 *    attaches trusted ActorContext metadata, and translates errors safely.
 */
export function createAuthInterceptor(options: AuthInterceptorOptions = {}): Interceptor {
  const publicRpcs = options.publicRpcs ?? DEFAULT_PUBLIC_RPCS;
  const allowedOrigins = options.allowedOrigins ?? new Set<string>();
  const resolveJwtOptions = options.getJwtOptions ?? defaultJwtOptions;

  return next => async req => {
    const requestId = resolveRequestId(req.header);
    stripInternalHeaders(req.header);
    req.header.set(REQUEST_ID_HEADER, requestId);
    req.contextValues.set(REQUEST_ID_CONTEXT_KEY, requestId);

    const procedure = `${req.service.typeName}/${req.method.name}`;
    if (!publicRpcs.has(procedure)) {
      let jwtOptions: JwtVerifyOptions;
      try {
        jwtOptions = resolveJwtOptions();
      } catch {
        throw new ConnectError('Authentication is temporarily unavailable.', Code.FailedPrecondition, {
          [REQUEST_ID_HEADER]: requestId,
          'cache-control': 'no-store',
        });
      }

      const origin = req.header.get('origin');
      const allowCookie = Boolean(origin && allowedOrigins.has(origin));
      const fallbackCookieToken = allowCookie
        ? readCookieValue(req.header.get('cookie'), ACCESS_COOKIE_NAME)
        : undefined;

      try {
        const { actor } = authenticateRequest(req.header, jwtOptions, {
          requestId,
          fallbackCookieToken,
        });
        applyActorMetadata(req.header, actor);
        req.contextValues.set(ACTOR_CONTEXT_KEY, actor);
      } catch (error) {
        throw toConnectError(error, requestId);
      }
    }

    try {
      const response = await next(req);
      response.header.set(REQUEST_ID_HEADER, requestId);
      return response;
    } catch (error) {
      throw toConnectError(error, requestId);
    }
  };
}
