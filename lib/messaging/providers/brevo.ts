import { createHash } from 'node:crypto';
import { mapHttpFailure, postJson } from './http';
import type { MessageProvider } from '../types';
import { parseEmailSender } from '../email-sender';

// Brevo requires a UUID idempotency key. Hash the stable logical key so retries
// reproduce the same UUID without exposing recipient data.
function brevoIdempotencyKey(key: string): string {
  const h = createHash('sha256').update(key).digest('hex').slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export const brevoProvider = (env: Record<string, string | undefined> = process.env): MessageProvider => ({
  channel: 'email',
  name: 'brevo',
  async send(msg) {
    const sender = parseEmailSender(env, msg.fromName);
    const res = await postJson(
      'https://api.brevo.com/v3/smtp/email',
      { 'api-key': env.BREVO_API_KEY ?? '' },
      { sender, to: [{ email: msg.to }], subject: msg.subject ?? '', textContent: msg.text, htmlContent: msg.html,
        ...(msg.idempotencyKey ? { headers: { idempotencyKey: brevoIdempotencyKey(msg.idempotencyKey) } } : {}) },
    );
    // Brevo idempotency expires after 30 minutes. A timeout may have been accepted,
    // and a delayed retry after that window could send a duplicate, so fail closed.
    if (!res) return { ok: false, retryable: false, safeToFallback: false, reason: 'brevo_delivery_unknown' };
    if (!res.ok) {
      const failure = await res.json().catch(() => ({})) as { code?: string };
      // Brevo returns 400 duplicate_parameter when this idempotency key was
      // already processed. That means the original message may be delivered;
      // never send it again through another channel/provider.
      if (failure.code === 'duplicate_parameter') {
        return { ok: false, retryable: false, safeToFallback: false, reason: 'idempotency_duplicate' };
      }
      // A 5xx may occur after provider-side acceptance. Do not retry after
      // Brevo's finite idempotency window or fall through to another channel.
      if (res.status >= 500) {
        return { ok: false, retryable: false, safeToFallback: false, reason: `brevo_http_${res.status}_ambiguous` };
      }
      return mapHttpFailure(res.status);
    }
    const j = (await res.json().catch(() => ({}))) as { messageId?: string };
    return { ok: true, providerId: j.messageId, provider: 'brevo' };
  },
});
