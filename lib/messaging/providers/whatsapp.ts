import { mapHttpFailure, NETWORK_FAILURE, postJson } from './http';
import type { MessageProvider } from '../types';

/**
 * WhatsApp Business Cloud API (Meta). Only pre-approved templates are ever sent;
 * template names come from env. No free-form messages.
 * NOT verified against a live account in this build.
 */
const TEMPLATE_ENV: Record<string, 'WHATSAPP_OTP_TEMPLATE' | 'WHATSAPP_INVITE_TEMPLATE' | 'WHATSAPP_SCHEDULE_UPDATE_TEMPLATE'> = {
  otp: 'WHATSAPP_OTP_TEMPLATE',
  invitation: 'WHATSAPP_INVITE_TEMPLATE',
  reminder: 'WHATSAPP_INVITE_TEMPLATE',
  access_code_notice: 'WHATSAPP_INVITE_TEMPLATE',
  blind_code: 'WHATSAPP_INVITE_TEMPLATE',
  schedule_update: 'WHATSAPP_SCHEDULE_UPDATE_TEMPLATE',
};

export const whatsappProvider = (env: Record<string, string | undefined> = process.env): MessageProvider => ({
  channel: 'whatsapp',
  name: env.WHATSAPP_PROVIDER ?? 'meta',
  async send(msg) {
    const envKey = TEMPLATE_ENV[msg.templateKey ?? ''];
    const template = envKey ? env[envKey] : undefined;
    if (!template) return { ok: false, retryable: false, reason: 'no_template' };
    const params = Object.values(msg.vars ?? {}).map((text) => ({ type: 'text', text }));
    const res = await postJson(
      `https://graph.facebook.com/v20.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      { authorization: `Bearer ${env.WHATSAPP_API_KEY}` },
      {
        messaging_product: 'whatsapp',
        to: msg.to.replace(/^\+/, ''),
        type: 'template',
        template: { name: template, language: { code: 'en' }, components: [{ type: 'body', parameters: params }] },
      },
    );
    if (!res) return NETWORK_FAILURE;
    if (!res.ok) return mapHttpFailure(res.status);
    const j = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[] };
    return { ok: true, providerId: j.messages?.[0]?.id };
  },
});
