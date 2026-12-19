import { revokeSession, sameOrigin, sessionCookie } from '@/lib/dashboard-auth';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  await revokeSession(request);
  return Response.json(
    { ok: true },
    { headers: { 'set-cookie': sessionCookie('') } },
  );
}
