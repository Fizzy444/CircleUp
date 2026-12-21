import { NextResponse } from 'next/server';

export const accessCookie = 'circleup_access';
export const refreshCookie = 'circleup_refresh';
const cookieOptions = () => ({ httpOnly: true, secure: process.env.AUTH_COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/' });

export function isSameOriginJson(request: Request) {
  const origin = request.headers.get('origin');
  return request.headers.get('content-type')?.split(';')[0].trim() === 'application/json' && (!origin || origin === new URL(request.url).origin);
}

export function sessionCookieResponse(result: { accessToken: string; refreshToken: string; expiresIn: number }, refreshExpiresIn: number) {
  if (typeof result.accessToken !== 'string' || typeof result.refreshToken !== 'string' || !Number.isInteger(result.expiresIn) || result.expiresIn <= 0 || !Number.isInteger(refreshExpiresIn) || refreshExpiresIn <= 0) throw new Error('Invalid session response');
  const response = NextResponse.json({ signedIn: true }, { headers: { 'Cache-Control': 'no-store' } });
  response.cookies.set(accessCookie, result.accessToken, { ...cookieOptions(), maxAge: result.expiresIn });
  response.cookies.set(refreshCookie, result.refreshToken, { ...cookieOptions(), maxAge: refreshExpiresIn });
  return response;
}

export function clearSessionCookies(response: NextResponse) {
  response.cookies.set(accessCookie, '', { ...cookieOptions(), maxAge: 0 });
  response.cookies.set(refreshCookie, '', { ...cookieOptions(), maxAge: 0 });
  return response;
}
