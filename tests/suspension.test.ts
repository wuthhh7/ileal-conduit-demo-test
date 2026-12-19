import { createHmac } from 'node:crypto';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { POST as webhook } from '@/app/api/line/webhook/route';
import { POST as intake } from '@/app/api/liff/intake/route';
import { PUT } from '@/app/api/patients/[id]/route';
import { blockedMessage } from '@/lib/suspension';

const { prepare, auth } = vi.hoisted(() => ({ prepare: vi.fn(), auth: vi.fn() }));
vi.mock('@/lib/server-db', () => ({
  getD1: () => ({ prepare }),
  getRuntimeConfig: () => ({
    lineSecret: 'test',
    liffProfileUrl:'https://liff.line.me/123-profile',
    liffSymptomUrl:'https://liff.line.me/123-report',
    lineToken: 'test',
    nursePhone: '000',
    dashboardUsername: 'nurse',
  }),
}));
vi.mock('@/lib/dashboard-auth', () => ({ isDashboardAuthorized: auth }));
const first = vi.fn(),
  bind = vi.fn(),
  network = vi.fn();
beforeEach(() => {
  first.mockReset();
  auth.mockReturnValue(true);
  const stmt = { first, bind, run: async () => ({}) };
  bind.mockReturnValue(stmt);
  prepare.mockReturnValue(stmt);
  vi.stubGlobal('fetch', network);
});
afterEach(() => vi.unstubAllGlobals());
function post(body: object) {
  return new Request('https://example.org', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}
const ctx = { params: Promise.resolve({ id: 'A' }) };
it('requires dashboard authorization', async () => {
  auth.mockReturnValue(false);
  expect((await PUT(post({}), ctx)).status).toBe(401);
  expect(prepare).not.toHaveBeenCalled();
});
it.each([1, 2, -1, '24', undefined])('rejects invalid duration %s', async (hours) => {
  expect((await PUT(post({ hours, version: 0, reason: 'spam' }), ctx)).status).toBe(400);
});
it.each([24, 168, null, 0])(
  'records allowed duration or release %s and rejects stale requests',
  async (hours) => {
    first.mockResolvedValueOnce({ id: 1 }).mockResolvedValueOnce(null);
    const action = () => PUT(post({ hours, version: 1, reason: 'spam' }), ctx);
    expect((await action()).status).toBe(200);
    expect(bind).toHaveBeenCalledWith(
      hours !== 0,
      hours || null,
      'spam',
      'nurse',
      'A',
      1,
      hours === 0,
    );
    expect((await action()).status).toBe(409);
  },
);
it.each(['profile', 'report', 'symptom'])(
  'blocks LIFF %s using verified identity',
  async (kind) => {
    network.mockResolvedValueOnce(Response.json({client_id:'123',expires_in:60}))
      .mockResolvedValueOnce(Response.json({ userId: 'A' }));
    first.mockResolvedValueOnce({ active: true, id: 3 });
    const res = await intake(post({ kind, accessToken: 'test', data: { userId: 'B' } }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain('000');
    expect(bind).toHaveBeenCalledWith('A');
    expect(prepare.mock.calls.some(([sql]) => /insert into/i.test(sql))).toBe(false);
  },
);
it('acknowledges blocked messages with one notice and no patient writes', async () => {
  first
    .mockResolvedValueOnce({ active: true, id: 3 })
    .mockResolvedValueOnce({ id: 3 })
    .mockResolvedValueOnce({ active: true, id: 3 })
    .mockResolvedValueOnce(null);
  network.mockResolvedValueOnce(Response.json({}));
  const event = {
    type: 'message',
    source: { userId: 'A' },
    message: { type: 'text', text: 'test' },
    replyToken: 'test',
  };
  const body = JSON.stringify({ events: [event, event] });
  const response = await webhook(
    new Request('https://example.org', {
      method: 'POST',
      body,
      headers: { 'x-line-signature': createHmac('sha256', 'test').update(body).digest('base64') },
    }),
  );
  expect(response.status).toBe(200);
  expect(network).toHaveBeenCalledTimes(1);
  expect(prepare.mock.calls.some(([sql]) => /insert into/i.test(sql))).toBe(false);
});
it('allows unaffected, expired and restored users', async () => {
  first.mockResolvedValueOnce(null).mockResolvedValueOnce({ active: false });
  expect(await blockedMessage('B')).toBeNull();
  expect(await blockedMessage('A')).toBeNull();
});
