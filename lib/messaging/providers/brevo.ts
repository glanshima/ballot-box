import { mapHttpFailure, NETWORK_FAILURE, postJson } from './http';
import type { MessageProvider } from '../types';
import { parseEmailSender } from '../email-sender';

export const brevoProvider = (env: Record<string, string | undefined> = process.env): MessageProvider => ({
  channel: 'email',
  name: 'brevo',
  async send(msg) {
    const sender = parseEmailSender(env, msg.fromName);
    const res = await postJson(
      'https://api.brevo.com/v3/smtp/email',
      { 'api-key': env.BREVO_API_KEY ?? '' },
      { sender, to: [{ email: msg.to }], subject: msg.subject ?? '', textContent: msg.text, htmlContent: msg.html },
    );
    if (!res) return NETWORK_FAILURE;
    if (!res.ok) return mapHttpFailure(res.status);
    const j = (await res.json().catch(() => ({}))) as { messageId?: string };
    return { ok: true, providerId: j.messageId };
  },
});
