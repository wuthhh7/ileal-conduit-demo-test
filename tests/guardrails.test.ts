import { afterEach, expect, it, vi } from 'vitest';
import { GET as notifications } from '@/app/api/dashboard/notifications/route';
import { GET as attachment } from '@/app/api/issues/[id]/image/route';
import { PATCH as reply } from '@/app/api/issues/[id]/route';
import { POST as submit } from '@/app/api/liff/intake/route';
import { issueImage } from '@/lib/issue-image';
import { pushLine } from '@/lib/line-push';
import { readJsonObject } from '@/lib/request-body';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('guards the queue, private photos and replies before reading any data', async () => {
  const ctx = { params: Promise.resolve({ id: '1' }) };
  const req = new Request('https://test/');
  expect((await notifications(req)).status).toBe(401);
  expect((await attachment(req, ctx)).status).toBe(401);
  expect((await reply(req, ctx)).status).toBe(401);
});

it('bounds JSON bytes even without Content-Length', async () => {
  const req = new Request('https://test/', {
    method: 'POST',
    body: '{"a":"ทดสอบ"}',
  });
  expect(await readJsonObject(req, 14)).toBeNull();
});

it('checks photo type, encoding and file signature', () => {
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=';
  expect(issueImage(png)?.type).toBe('image/png');
  for (const bad of [
    png.replace('png', 'jpeg'),
    png + ',more',
    png.replace('png', 'svg+xml'),
    'data:image/png;base64,ZmFrZQ==',
    false,
  ])
    expect(issueImage(bad)).toBeNull();
});

it.each([
  { client_id: 'different', expires_in: 300 },
  { client_id: '123', expires_in: 0 },
  { client_id: '123', expires_in: '60' },
])('rejects invalid LIFF identity before profile lookup', async (info) => {
  vi.stubEnv('LIFF_SYMPTOM_URL', 'https://liff.line.me/123-demo');
  const network = vi.fn().mockResolvedValue(Response.json(info));
  vi.stubGlobal('fetch', network);
  const response = await submit(
    new Request('https://test/', {
      method: 'POST',
      body: JSON.stringify({
        accessToken: 'synthetic',
        kind: 'report',
        data: {},
      }),
    }),
  );
  expect(response.status).toBe(401);
  expect(network).toHaveBeenCalledTimes(1);
});

it('does not contact LINE for malformed submissions', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  for (const value of [
    null,
    [],
    { accessToken: 'token', kind: 'unknown', data: {} },
    { accessToken: 'token', kind: 'report', data: [] },
  ]) {
    expect(
      (
        await submit(
          new Request('https://test/', {
            method: 'POST',
            body: JSON.stringify(value),
          }),
        )
      ).status,
    ).toBe(400);
  }
  expect(network).not.toHaveBeenCalled();
});

it('distinguishes a confirmed retry from an ambiguous failure', async () => {
  vi.stubEnv('LINE_CHANNEL_ACCESS_TOKEN', 'fake');
  const network = vi
    .fn()
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(
      new Response(null, {
        status: 409,
        headers: { 'x-line-accepted-request-id': 'test' },
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 400 }));
  vi.stubGlobal('fetch', network);
  const key = crypto.randomUUID();
  for (const expected of ['uncertain', 'uncertain', 'accepted', 'rejected'])
    expect(await pushLine('test', 'sample', key)).toBe(expected);
  for (const [, init] of network.mock.calls)
    expect(init.headers['X-Line-Retry-Key']).toBe(key);
});
