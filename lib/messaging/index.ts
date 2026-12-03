import { availableChannels } from './channels';
import { brevoProvider } from './providers/brevo';
import { consoleProvider } from './providers/console';
import { resendProvider } from './providers/resend';
import { smsProvider } from './providers/sms';
import { whatsappProvider } from './providers/whatsapp';
import type { Channel, MessageProvider, SendInput, SendResult } from './types';

export * from './types';

/** Resolve the configured provider for a channel (config only: switching needs no code change). */
export function getProvider(channel: Channel, env: Record<string, string | undefined> = process.env): MessageProvider | null {
  if (!availableChannels(env).includes(channel)) {
    return env.NODE_ENV !== 'production' && env[`${channel.toUpperCase()}_PROVIDER`] === 'console' ? consoleProvider(channel) : null;
  }
  if (channel === 'email') return env.EMAIL_PROVIDER === 'brevo' ? brevoProvider(env) : env.EMAIL_PROVIDER === 'console' ? consoleProvider('email') : resendProvider(env);
  if (env[`${channel.toUpperCase()}_PROVIDER`] === 'console') return consoleProvider(channel);
  return channel === 'sms' ? smsProvider(env) : whatsappProvider(env);
}

/** The only function the app calls to deliver a message. NEVER throws on provider errors. */
export async function sendMessage(channel: Channel, msg: SendInput, env: Record<string, string | undefined> = process.env): Promise<SendResult> {
  const provider = getProvider(channel, env);
  if (!provider) return { ok: false, retryable: false, reason: 'channel_not_configured' };
  try {
    return await provider.send(msg);
  } catch {
    return { ok: false, retryable: true, reason: 'provider_exception' };
  }
}
