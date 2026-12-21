import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { isSameOriginJson, sessionCookieResponse } from '../../../features/auth/session-cookies';

export async function POST(request: Request) {
  if (!isSameOriginJson(request)) {
    return NextResponse.json({ code: 'INVALID_ARGUMENT', message: 'Invalid login request.', requestId: randomUUID() }, { status: 400 });
  }
  try {
    const body = await request.json();
    const upstream = await fetch(`${process.env.GATEWAY_API_URL ?? 'http://localhost:3000/api/v1'}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const result = await upstream.json();
    if (!upstream.ok) return NextResponse.json(result, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
    return sessionCookieResponse(result, 30 * 24 * 60 * 60);
  } catch {
    return NextResponse.json({ code: 'UNAVAILABLE', message: 'Login is temporarily unavailable.', requestId: randomUUID() }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
