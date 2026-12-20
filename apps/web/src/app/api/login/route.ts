import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';

export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' || (origin && origin !== new URL(request.url).origin)) {
    return NextResponse.json({ code: 'INVALID_ARGUMENT', message: 'Invalid login request.', requestId: randomUUID() }, { status: 400 });
  }
  try {
    const body = await request.json();
    const upstream = await fetch(`${process.env.GATEWAY_API_URL ?? 'http://localhost:3000/api/v1'}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const result = await upstream.json();
    if (!upstream.ok) return NextResponse.json(result, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
    if (typeof result.accessToken !== 'string' || typeof result.refreshToken !== 'string' || !Number.isInteger(result.expiresIn) || result.expiresIn <= 0) throw new Error('Invalid login response');
    const response = NextResponse.json({ signedIn: true }, { headers: { 'Cache-Control': 'no-store' } });
    const secure = process.env.AUTH_COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production';
    const options = { httpOnly: true, secure, sameSite: 'lax' as const, path: '/' };
    response.cookies.set('circleup_access', result.accessToken, { ...options, maxAge: result.expiresIn });
    response.cookies.set('circleup_refresh', result.refreshToken, { ...options, maxAge: 30 * 24 * 60 * 60 });
    return response;
  } catch {
    return NextResponse.json({ code: 'UNAVAILABLE', message: 'Login is temporarily unavailable.', requestId: randomUUID() }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
