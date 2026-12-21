import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { clearSessionCookies, isSameOriginJson, refreshCookie, sessionCookieResponse } from '../../../features/auth/session-cookies';

export async function POST(request: NextRequest) {
  const requestId = randomUUID();
  const headers = { 'Cache-Control': 'no-store' };
  if (!isSameOriginJson(request)) return NextResponse.json({ code: 'INVALID_ARGUMENT', message: 'Invalid session renewal request.', requestId }, { status: 400, headers });
  const refreshToken = request.cookies.get(refreshCookie)?.value;
  if (!refreshToken) return clearSessionCookies(NextResponse.json({ code: 'UNAUTHENTICATED', message: 'Your session has expired. Sign in again.', requestId }, { status: 401, headers }));
  try {
    const upstream = await fetch(`${process.env.GATEWAY_API_URL ?? 'http://localhost:3000/api/v1'}/auth/refresh`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }), signal: AbortSignal.timeout(20000),
    });
    const result = await upstream.json();
    if (!upstream.ok) {
      const response = NextResponse.json(result, { status: upstream.status, headers });
      return upstream.status === 401 ? clearSessionCookies(response) : response;
    }
    return sessionCookieResponse(result, result.refreshExpiresIn);
  } catch {
    return NextResponse.json({ code: 'UNAVAILABLE', message: 'Session renewal is temporarily unavailable.', requestId }, { status: 503, headers });
  }
}
