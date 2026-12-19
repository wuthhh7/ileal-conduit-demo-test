import {
  createDashboardSession,
  reserveLoginAttempt,
  resetLoginAttempts,
  sameOrigin,
  sessionCookie,
} from '@/lib/dashboard-auth';
import { readJsonObject } from '@/lib/request-body';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const body = await readJsonObject(request, 4096);
  const denied = () =>
    Response.json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }, { status: 401 });
  if (typeof body?.username !== 'string' || typeof body.password !== 'string')
    return denied();
  const key = await reserveLoginAttempt(request);
  if (!key)
    return Response.json(
      { error: 'กรุณารอ 5 นาทีแล้วลองอีกครั้ง' },
      { status: 429, headers: { 'Retry-After': '300' } },
    );
  const token = await createDashboardSession(
    body.username.trim(),
    body.password,
  );
  if (!token) return denied();
  await resetLoginAttempts(key);
  return Response.json(
    { ok: true },
    { headers: { 'set-cookie': sessionCookie(token) } },
  );
}
