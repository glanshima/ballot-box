import type { SendResult } from '../types';

/** Map an HTTP failure to our contract. 429 = quota/rate; 5xx/network = retryable; other 4xx = permanent. */
export function mapHttpFailure(status: number, quotaHint = false): SendResult {
  if (status === 429 || quotaHint) return { ok: false, retryable: true, quotaExceeded: true, reason: `http_${status}` };
  if (status >= 500) return { ok: false, retryable: true, reason: `http_${status}` };
  return { ok: false, retryable: false, reason: `http_${status}` };
}

export async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<Response | null> {
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return null; // network/timeout: caller treats as retryable
  }
}

export const NETWORK_FAILURE: SendResult = { ok: false, retryable: true, reason: 'network' };
