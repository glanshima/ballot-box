import { mapHttpFailure, NETWORK_FAILURE, postJson } from './http';
import type { MessageProvider } from '../types';

/**
 * SMS via Termii (Nigeria-focused). Provider chosen at build time; see DECISIONS.md.
 * Uses the transactional ("dnd") route so messages reach numbers with DND on.
 * NOT verified against a live account in this build: confirm route + sender-ID registration before launch.
 */
export const smsProvider = (env: Record<string, string | undefined> = process.env): MessageProvider => ({
  channel: 'sms',
  name: env.SMS_PROVIDER ?? 'termii',
  async send(msg) {
    const res = await postJson('https://api.ng.termii.com/api/sms/send', {}, {
      api_key: env.SMS_API_KEY,
      to: msg.to.replace(/^\+/, ''),
      from: env.SMS_SENDER_ID,
      sms: msg.text,
      type: 'plain',
      channel: 'dnd',
    });
    if (!res) return NETWORK_FAILURE;
    if (!res.ok) return mapHttpFailure(res.status, false);
    const j = (await res.json().catch(() => ({}))) as { message_id?: string };
    return { ok: true, providerId: j.message_id };
  },
});
