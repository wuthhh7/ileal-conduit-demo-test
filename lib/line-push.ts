import { getRuntimeConfig } from './server-db';

export async function pushLine(userId: string, text: string, retryKey: string) {
  const token = getRuntimeConfig().lineToken;
  if (!token) return 'rejected';
  try {
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'X-Line-Retry-Key': retryKey,
      },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ to: userId, messages: [{ type: 'text', text }] }),
    });
    if (
      response.ok ||
      (response.status === 409 &&
        response.headers.get('x-line-accepted-request-id'))
    )
      return 'accepted';
    return response.status >= 500 || [408, 409].includes(response.status)
      ? 'uncertain'
      : 'rejected';
  } catch {
    return 'uncertain';
  }
}
