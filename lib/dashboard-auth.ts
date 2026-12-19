import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { getD1, getRuntimeConfig } from './server-db';

export const SESSION_SECONDS = 8 * 60 * 60;

function digest(input: string) {
  return createHash('sha256').update(input).digest();
}

function sessionKey(token: string) {
  const { dashboardUsername, dashboardPassword } = getRuntimeConfig();
  return digest(
    JSON.stringify([token, dashboardUsername, dashboardPassword]),
  ).toString('hex');
}

export function sameOrigin(request: Request) {
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  return (
    (!site || site === 'same-origin' || site === 'none') &&
    (!origin || origin === new URL(request.url).origin)
  );
}

function readToken(request: Request) {
  return request.headers
    .get('cookie')
    ?.match(/(?:^|;\s*)dashboard_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

export function sessionCookie(token: string) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `dashboard_session=${token}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=${token ? SESSION_SECONDS : 0}`;
}

export async function isDashboardAuthorized(request: Request) {
  const token = readToken(request);
  if (!token || !sameOrigin(request) || !getRuntimeConfig().dashboardPassword)
    return false;
  return Boolean(
    await getD1()
      .prepare(
        'select 1 from dashboard_sessions where key_hash = ? and expires_at > now()',
      )
      .bind(sessionKey(token))
      .first(),
  );
}

export async function revokeSession(request: Request) {
  const token = readToken(request);
  if (token)
    await getD1()
      .prepare('delete from dashboard_sessions where key_hash = ?')
      .bind(sessionKey(token))
      .run();
}

export async function createDashboardSession(
  username: string,
  password: string,
) {
  const config = getRuntimeConfig();
  if (
    !config.dashboardPassword ||
    !timingSafeEqual(
      digest(JSON.stringify([username, password])),
      digest(
        JSON.stringify([config.dashboardUsername, config.dashboardPassword]),
      ),
    )
  )
    return null;
  const token = randomBytes(32).toString('hex');
  await getD1()
    .prepare(`with expired as (
      delete from dashboard_sessions where expires_at <= now()
    ) insert into dashboard_sessions (key_hash,expires_at)
      values (?, now() + ?::integer * interval '1 second')`)
    .bind(sessionKey(token), SESSION_SECONDS)
    .run();
  return token;
}

// Only trust Netlify's own client header behind its edge. Other deployments share a bucket.
export async function reserveLoginAttempt(request: Request) {
  const address =
    process.env.NETLIFY === 'true'
      ? request.headers.get('x-nf-client-connection-ip')
      : null;
  const key = digest(address || 'shared').toString('hex');
  const attempt = await getD1()
    .prepare(`
    with expired as (delete from dashboard_attempts where expires_at <= now() and key_hash <> ?)
    insert into dashboard_attempts as a (key_hash, attempts, expires_at)
    values (?, 1, now() + interval '5 minutes')
    on conflict (key_hash) do update set
      attempts = case when a.expires_at <= now() then 1 else a.attempts + 1 end,
      expires_at = case when a.expires_at <= now() then excluded.expires_at else a.expires_at end
    where a.attempts < 10 or a.expires_at <= now()
    returning attempts`)
    .bind(key, key)
    .first();
  return attempt ? key : null;
}

export async function resetLoginAttempts(key: string) {
  await getD1()
    .prepare('delete from dashboard_attempts where key_hash = ?')
    .bind(key)
    .run();
}
