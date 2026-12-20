import { randomUUID } from 'node:crypto';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = typeof body?.token === 'string' ? 'verify-email' : 'request-verification';
    const response = await fetch(`${process.env.GATEWAY_API_URL ?? 'http://localhost:3000/api/v1'}/auth/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(18000),
    });
    return Response.json(await response.json(), { status: response.status });
  } catch {
    return Response.json({ code: 'UNAVAILABLE', message: 'Verification is temporarily unavailable.', requestId: randomUUID() }, { status: 503 });
  }
}
