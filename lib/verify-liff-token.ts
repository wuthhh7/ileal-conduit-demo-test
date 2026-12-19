import { getRuntimeConfig } from './server-db';

export function getLiffApp(profile: boolean) {
  const config = getRuntimeConfig();
  const appUrl = profile ? config.liffProfileUrl : config.liffSymptomUrl;
  const id = /^https:\/\/liff\.line\.me\/(\d+-[a-zA-Z0-9]+)\/?$/.exec(
    appUrl,
  )?.[1];
  if (!id) throw new Error('Invalid LIFF configuration');
  return { id, url: appUrl, channel: id.split('-')[0] };
}

export async function verifyLiffToken(accessToken: string, profile: boolean) {
  const { channel } = getLiffApp(profile);
  const url = new URL('https://api.line.me/oauth2/v2.1/verify');
  url.searchParams.set('access_token', accessToken);
  const res = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  });
  if (res.status >= 500 || res.status === 429)
    throw new Error('LINE unavailable');
  if (!res.ok) return false;
  const info = await res.json();
  return (
    info.client_id === channel &&
    Number.isFinite(info.expires_in) &&
    info.expires_in > 0
  );
}
