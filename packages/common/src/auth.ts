import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { GrpcAppError } from './errors';
import {
  AUTHORIZATION_HEADER,
  type AccountRole,
  type ActorContext,
  type HeaderDeletable,
  type MetadataReader,
  extractBearerToken,
  isAccountRole,
  isUuid,
  readRequestId,
  stripInternalHeaders,
} from './metadata';
import type { UUID } from './identifiers';

export interface AccessTokenClaims {
  sub: UUID;
  iss: string;
  aud: string | string[];
  iat: number;
  exp: number;
  jti: string;
  roles: AccountRole[];
}

export interface JwtVerifyOptions {
  secret: string;
  issuer: string;
  audience: string;
  clockToleranceSeconds?: number;
  nowSeconds?: number;
}

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  if (!segment || !BASE64URL_PATTERN.test(segment)) {
    return null;
  }
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function verifyAudience(aud: unknown, expected: string): boolean {
  if (typeof aud === 'string') {
    return aud === expected;
  }
  if (Array.isArray(aud)) {
    return aud.some(entry => entry === expected);
  }
  return false;
}

function invalidToken(requestId?: UUID): GrpcAppError {
  return GrpcAppError.unauthenticated('Your session has expired. Sign in again.', requestId);
}

/**
 * Verifies a CircleUp HS256 JWT access token using Node's crypto module (zero external dependencies).
 * Enforces algorithm allow-list (HS256 only), constant-time signature comparison, issuer, audience,
 * expiry, jti, canonical UUID subject, and valid AccountRole claims.
 */
export function verifyAccessToken(
  token: string,
  options: JwtVerifyOptions,
  requestId?: UUID,
): AccessTokenClaims {
  if (!options.secret || Buffer.byteLength(options.secret, 'utf8') < 32) {
    throw GrpcAppError.failedPrecondition('Authentication is temporarily unavailable.', requestId);
  }
  if (typeof token !== 'string') {
    throw invalidToken(requestId);
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw invalidToken(requestId);
  }
  const [headerSegment, payloadSegment, signatureSegment] = parts;
  if (!headerSegment || !payloadSegment || !signatureSegment || !BASE64URL_PATTERN.test(signatureSegment)) {
    throw invalidToken(requestId);
  }

  const header = decodeBase64UrlJson(headerSegment);
  if (!header || header.alg !== 'HS256' || (header.typ !== undefined && header.typ !== 'JWT')) {
    throw invalidToken(requestId);
  }

  const expectedSignature = createHmac('sha256', options.secret)
    .update(`${headerSegment}.${payloadSegment}`)
    .digest();
  const actualSignature = Buffer.from(signatureSegment, 'base64url');
  if (
    expectedSignature.length !== actualSignature.length ||
    !timingSafeEqual(expectedSignature, actualSignature)
  ) {
    throw invalidToken(requestId);
  }

  const payload = decodeBase64UrlJson(payloadSegment);
  if (!payload) {
    throw invalidToken(requestId);
  }

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = Math.max(0, options.clockToleranceSeconds ?? 0);

  if (payload.iss !== options.issuer || !verifyAudience(payload.aud, options.audience)) {
    throw invalidToken(requestId);
  }
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || now >= payload.exp + tolerance) {
    throw invalidToken(requestId);
  }
  if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > now + tolerance) {
    throw invalidToken(requestId);
  }
  if (typeof payload.nbf === 'number' && (!Number.isFinite(payload.nbf) || now < payload.nbf - tolerance)) {
    throw invalidToken(requestId);
  }
  if (typeof payload.jti !== 'string' || payload.jti.trim().length === 0) {
    throw invalidToken(requestId);
  }
  if (!isUuid(payload.sub)) {
    throw invalidToken(requestId);
  }
  if (!Array.isArray(payload.roles) || payload.roles.length === 0) {
    throw invalidToken(requestId);
  }

  const roles: AccountRole[] = [];
  for (const role of payload.roles) {
    if (!isAccountRole(role)) {
      throw invalidToken(requestId);
    }
    if (!roles.includes(role)) {
      roles.push(role);
    }
  }

  return {
    sub: payload.sub.toLowerCase(),
    iss: payload.iss,
    aud: payload.aud as string | string[],
    iat: payload.iat,
    exp: payload.exp,
    jti: payload.jti,
    roles,
  };
}

export interface AuthenticateRequestResult {
  actor: ActorContext;
  claims: AccessTokenClaims;
}

export function resolveRequestId(headers: MetadataReader | Record<string, unknown>): UUID {
  return readRequestId(headers) ?? randomUUID();
}

export function readCookieValue(cookieHeader: string | null | undefined, name: string): string | undefined {
  if (typeof cookieHeader !== 'string' || !cookieHeader) {
    return undefined;
  }
  const match = cookieHeader
    .split(';')
    .map(part => part.trim())
    .find(part => part.startsWith(`${name}=`));
  const value = match?.slice(name.length + 1);
  return value ? value : undefined;
}

/**
 * Strips any client-supplied internal actor headers, extracts a Bearer token (or optional cookie),
 * verifies the HS256 JWT, and returns the trusted ActorContext plus validated claims.
 */
export function authenticateRequest(
  headers: (MetadataReader & HeaderDeletable) | Record<string, unknown>,
  jwtOptions: JwtVerifyOptions,
  options?: { requestId?: UUID; fallbackCookieToken?: string },
): AuthenticateRequestResult {
  const requestId = options?.requestId ?? resolveRequestId(headers);
  stripInternalHeaders(headers);

  let rawAuth: string | undefined;
  if (typeof (headers as MetadataReader).get === 'function') {
    const val = (headers as MetadataReader).get(AUTHORIZATION_HEADER);
    rawAuth = typeof val === 'string' ? val : Array.isArray(val) && typeof val[0] === 'string' ? val[0] : undefined;
  } else {
    const record = headers as Record<string, unknown>;
    const val = record[AUTHORIZATION_HEADER] ?? record.Authorization;
    rawAuth = typeof val === 'string' ? val : undefined;
  }

  const token = extractBearerToken(rawAuth) ?? options?.fallbackCookieToken ?? null;
  if (!token) {
    throw GrpcAppError.unauthenticated('Authentication is required.', requestId);
  }

  const claims = verifyAccessToken(token, jwtOptions, requestId);
  return {
    actor: {
      userId: claims.sub,
      roles: claims.roles,
      requestId,
    },
    claims,
  };
}
