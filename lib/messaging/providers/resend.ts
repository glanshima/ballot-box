import { mapHttpFailure, NETWORK_FAILURE, postJson } from './http';
import type { MessageProvider } from '../types';
import { formatEmailFrom } from '../email-sender';

export const resendProvider = (env: Record<string, string | undefined> = process.env): MessageProvider => ({
  channel: 'email',
  name: 'resend',
  async send(msg) {
    const res = await postJson(
      'https://api.resend.com/emails',
      { authorization: `Bearer ${env.RESEND_API_KEY}`, ...(msg.idempotencyKey ? { 'Idempotency-Key': msg.idempotencyKey } : {}) },
      { from: formatEmailFrom(env, msg.fromName), to: [msg.to], subject: msg.subject ?? '', text: msg.text, html: msg.html },
    );
    if (!res) return NETWORK_FAILURE;
    if (!res.ok) return mapHttpFailure(res.status);
    const j = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, providerId: j.id, provider: 'resend' };
  },
});
