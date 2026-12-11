import { mapHttpFailure, NETWORK_FAILURE, postJson } from './http';
import type { MessageProvider } from '../types';
import { parseEmailSender } from '../email-sender';

/** "Name <addr@x>" or "addr@x" -> { name?, email } */
function parseFrom(from: string): { name?: string; email: string } {
  const m = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return m ? { name: m[1] || undefined, email: m[2]! } : { email: from.trim() };
}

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
