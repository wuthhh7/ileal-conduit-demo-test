import { afterEach, expect, it, vi } from 'vitest';
import {
  createDashboardSession,
  isDashboardAuthorized,
} from '@/lib/dashboard-auth';
import { POST } from '@/app/api/auth/login/route';
import { GET } from '@/app/api/dashboard/route';

const { sessions, attempts } = vi.hoisted(() => ({
  sessions: new Set<string>(),
  attempts: { count: 0 },
}));
vi.mock('@/lib/server-db', async (original) => ({
  ...(await original<typeof import('@/lib/server-db')>()),
  getD1: () => ({
    prepare: (sql: string) => ({
      bind: (key: string) => ({
        first: async () =>
          sql.includes('dashboard_attempts')
            ? ++attempts.count <= 10
            : sessions.has(key),
        run: async () => {
          if (sql.includes('dashboard_attempts')) attempts.count = 0;
          else if (sql.includes('insert into dashboard_sessions'))
            sessions.add(key);
          else sessions.delete(key);
        },
      }),
    }),
  }),
}));
afterEach(() => {
  sessions.clear();
  attempts.count = 0;
  vi.unstubAllEnvs();
});
it('fails closed when password is unconfigured', async () => {
  vi.stubEnv('DASHBOARD_PASSWORD', '');
  expect(await createDashboardSession('admin', 'demo1234')).toBeNull();
  expect(
    await isDashboardAuthorized(new Request('https://test/api/dashboard')),
  ).toBe(false);
});
it('rejects wrong credentials and tampered/missing cookies', async () => {
  vi.stubEnv('DASHBOARD_PASSWORD', 'synthetic-test-password');
  expect(await createDashboardSession('admin', 'wrong')).toBeNull();
  expect(
    await createDashboardSession('other', 'synthetic-test-password'),
  ).toBeNull();
  const token = await createDashboardSession(
    'admin',
    'synthetic-test-password',
  );
  expect(
    await isDashboardAuthorized(
      new Request('https://test', {
        headers: { cookie: `dashboard_session=${token}` },
      }),
    ),
  ).toBe(true);
  expect(
    await isDashboardAuthorized(
      new Request('https://test', {
        headers: { cookie: `dashboard_session=${token}tampered` },
      }),
    ),
  ).toBe(false);
  expect((await GET(new Request('https://test/api/dashboard'))).status).toBe(
    401,
  );
});
it('login issues a secure httpOnly session cookie in production', async () => {
  vi.stubEnv('DASHBOARD_PASSWORD', 'synthetic-test-password');
  vi.stubEnv('NODE_ENV', 'production');
  const response = await POST(
    new Request('https://test/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: 'admin',
        password: 'synthetic-test-password',
      }),
    }),
  );
  expect(response.status).toBe(200);
  const cookie = response.headers.get('set-cookie');
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('Secure');
  expect(cookie).toContain('SameSite=Lax');
});
it('rejects malformed login JSON', async () => {
  vi.stubEnv('DASHBOARD_PASSWORD', 'synthetic-test-password');
  expect(
    (await POST(new Request('https://test', { method: 'POST', body: '{' })))
      .status,
  ).toBe(401);
});

it('creates unique revocable sessions and rejects cross-site requests', async () => {
  vi.stubEnv('DASHBOARD_PASSWORD', 'test');
  const token = await createDashboardSession('admin', 'test');
  expect(token).not.toBe(await createDashboardSession('admin', 'test'));
  const cookie = 'dashboard_session=' + token;
  const request = new Request('https://test/api/auth/logout', {
    method: 'POST',
    headers: { cookie },
  });
  expect(await isDashboardAuthorized(request)).toBe(true);
  const external = new Request(request, {
    headers: { cookie, origin: 'https://other.test' },
  });
  expect(await isDashboardAuthorized(external)).toBe(false);
  expect((await POST(external)).status).toBe(403);
  const { POST: logout } = await import('@/app/api/auth/logout/route');
  expect((await logout(request)).headers.get('set-cookie')).toContain(
    'Max-Age=0',
  );
  expect(await isDashboardAuthorized(request)).toBe(false);
});

it('limits repeated logins and handles null and oversized JSON', async () => {
  vi.stubEnv('DASHBOARD_PASSWORD', 'test');
  const login = (body: string) =>
    POST(new Request('https://test', { method: 'POST', body }));
  for (const value of ['null', '[]', ' '.repeat(4096) + '{}'])
    expect((await login(value)).status).toBe(401);
  for (let i = 0; i < 10; i++)
    expect(
      (await login('{"username":"admin","password":"wrong"}')).status,
    ).toBe(401);
  expect((await login('{"username":"admin","password":"test"}')).status).toBe(
    429,
  );
});
