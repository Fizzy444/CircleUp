import { randomUUID } from 'node:crypto';

export async function POST(request: Request) {
  const regionId = process.env.REGISTRATION_REGION_ID;
  if (!regionId) return Response.json({ code: 'FAILED_PRECONDITION', message: 'Registration is unavailable. Contact the administrator.', requestId: randomUUID() }, { status: 503 });
  try {
    const input = await request.json();
    const upstream = await fetch(`${process.env.GATEWAY_API_URL ?? 'http://localhost:3000/api/v1'}/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, regionId }), signal: AbortSignal.timeout(15000),
    });
    return Response.json(await upstream.json(), { status: upstream.status });
  } catch {
    return Response.json({ code: 'UNAVAILABLE', message: 'Unable to create your account. Try again.', requestId: randomUUID() }, { status: 503 });
  }
}
