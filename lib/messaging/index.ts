import { availableChannels } from './channels';
import { brevoProvider } from './providers/brevo';
import { consoleProvider } from './providers/console';
import { resendProvider } from './providers/resend';
import { smsProvider } from './providers/sms';
import { whatsappProvider } from './providers/whatsapp';
import type { Channel, MessageProvider, SendInput, SendResult } from './types';

export * from './types';

type EmailProviderName = 'resend' | 'brevo';

function emailProvider(name: EmailProviderName, env: Record<string, string | undefined>): MessageProvider | null {
  if (!env.EMAIL_FROM) return null;
  if (name === 'resend' && env.RESEND_API_KEY) return resendProvider(env);
  if (name === 'brevo' && env.BREVO_API_KEY) return brevoProvider(env);
  return null;
}

function primaryEmailName(env: Record<string, string | undefined>): EmailProviderName {
  return env.EMAIL_PROVIDER === 'brevo' ? 'brevo' : 'resend';
}

/** Resolve the configured default provider for a channel (legacy callers remain supported). */
export function getProvider(channel: Channel, env: Record<string, string | undefined> = process.env): MessageProvider | null {
  if (!availableChannels(env).includes(channel)) {
    return env.NODE_ENV !== 'production' && env[`${channel.toUpperCase()}_PROVIDER`] === 'console' ? consoleProvider(channel) : null;
  }
  if (channel === 'email') {
    if (env.EMAIL_PROVIDER === 'console') return env.NODE_ENV !== 'production' ? consoleProvider('email') : null;
    return emailProvider(primaryEmailName(env), env);
  }
  if (env[`${channel.toUpperCase()}_PROVIDER`] === 'console') return consoleProvider(channel);
  return channel === 'sms' ? smsProvider(env) : whatsappProvider(env);
}

async function sendEmail(msg: SendInput, env: Record<string, string | undefined>): Promise<SendResult> {
  if (env.EMAIL_PROVIDER === 'console' && env.NODE_ENV !== 'production') return consoleProvider('email').send(msg);
  const primaryName = primaryEmailName(env);
  const bulkName = env.EMAIL_BULK_PROVIDER === 'brevo' || env.EMAIL_BULK_PROVIDER === 'resend'
    ? env.EMAIL_BULK_PROVIDER
    : primaryName;
  const selectedName = msg.purpose === 'bulk' ? bulkName : primaryName;
  // If a specifically selected bulk adapter is not configured, preserve delivery by
  // using the configured primary provider; never silently route to an unconfigured adapter.
  const selected = emailProvider(selectedName, env) ?? (selectedName !== primaryName ? emailProvider(primaryName, env) : null);
  if (!selected) return { ok: false, retryable: false, reason: 'channel_not_configured' };

  try {
    const first = await selected.send(msg);
    if (first.ok) return { ...first, provider: selected.name };
    // Never fail over after a timeout, network error, 5xx, or in-progress 409:
    // the original provider may already have accepted the message.
    if (!first.safeToFallback || (msg.purpose === 'bulk' && first.quotaExceeded)) return { ...first, provider: selected.name };

    // Bulk normally falls back to the primary Resend provider. Transactional
    // messages use the explicitly configured fallback (if any).
    const configuredFallback = env.EMAIL_FALLBACK_PROVIDER;
    const fallbackName = msg.purpose === 'bulk'
      ? primaryName
      : configuredFallback === 'resend' || configuredFallback === 'brevo'
        ? configuredFallback
        : undefined;
    if (!fallbackName || fallbackName === selected.name) return { ...first, provider: selected.name };
    const fallback = emailProvider(fallbackName, env);
    if (!fallback) return { ...first, provider: selected.name };

    try {
      const second = await fallback.send(msg);
      return second.ok
        ? { ...second, provider: fallback.name }
        : { ...second, provider: fallback.name, reason: `fallback_${second.reason}` };
    } catch {
      return { ok: false, retryable: true, safeToFallback: false, provider: fallback.name, reason: 'fallback_provider_exception' };
    }
  } catch {
    // An exception may be a timeout after provider acceptance. Do not send via
    // another provider; the caller must reconcile or retry with the same key.
    return { ok: false, retryable: true, safeToFallback: false, provider: selected.name, reason: 'provider_exception' };
  }
}

/** The only function the app calls to deliver a message. NEVER throws on provider errors. */
export async function sendMessage(channel: Channel, msg: SendInput, env: Record<string, string | undefined> = process.env): Promise<SendResult> {
  if (channel === 'email') return sendEmail(msg, env);
  const provider = getProvider(channel, env);
  if (!provider) return { ok: false, retryable: false, reason: 'channel_not_configured' };
  try {
    return await provider.send(msg);
  } catch {
    return { ok: false, retryable: true, reason: 'provider_exception' };
  }
}
