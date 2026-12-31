import { ALL_CHANNELS, type Channel } from './types';

/** Which providers are configured. A channel is "available" only if its provider env vars are set. */
export function availableChannels(env: Record<string, string | undefined> = process.env): Channel[] {
  const out: Channel[] = [];
  const ep = env.EMAIL_PROVIDER;
  const primaryReady = ep === 'brevo'
    ? !!(env.BREVO_API_KEY && env.EMAIL_FROM)
    : ep === 'console'
      ? env.NODE_ENV !== 'production'
      : !!(env.RESEND_API_KEY && env.EMAIL_FROM);
  const bulkReady = env.EMAIL_BULK_PROVIDER === 'brevo'
    ? !!(env.BREVO_API_KEY && env.EMAIL_FROM)
    : env.EMAIL_BULK_PROVIDER === 'resend'
      ? !!(env.RESEND_API_KEY && env.EMAIL_FROM)
      : false;
  // Back-compat: an unset EMAIL_PROVIDER means Resend.
  if (primaryReady || bulkReady) out.push('email');
  if (env.SMS_PROVIDER && env.SMS_API_KEY) out.push('sms');
  if (env.WHATSAPP_PROVIDER && env.WHATSAPP_API_KEY) out.push('whatsapp');
  return out;
}

export const CHANNEL_LABEL: Record<Channel, string> = { email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' };
export const DEFAULT_MULTICHANNEL_ORDER: Channel[] = ['email', 'whatsapp', 'sms'];

export type ChannelPreset = 'email' | 'sms' | 'whatsapp' | 'multichannel';

export function presetOf(channels: Channel[]): ChannelPreset {
  if (channels.length === 1) return channels[0]!;
  return 'multichannel';
}

/**
 * Server-side validation of an election's delivery_channels:
 * non-empty, unique, known values, every channel configured (never trust the UI).
 */
export function validateDeliveryChannels(
  requested: readonly string[],
  available: readonly Channel[],
): { ok: true; channels: Channel[] } | { ok: false; error: string } {
  if (requested.length === 0) return { ok: false, error: 'Select at least one delivery channel.' };
  const seen = new Set<string>();
  for (const c of requested) {
    if (!(ALL_CHANNELS as string[]).includes(c)) return { ok: false, error: `Unknown channel "${c}".` };
    if (seen.has(c)) return { ok: false, error: `Channel "${c}" is listed twice.` };
    seen.add(c);
    if (!available.includes(c as Channel)) return { ok: false, error: `${CHANNEL_LABEL[c as Channel]} is not configured.` };
  }
  return { ok: true, channels: requested as Channel[] };
}

export type Addressable = { email: string | null; phone: string | null };

/** Address on a given channel, or null when the voter has none. */
export function addressFor(voter: Addressable, channel: Channel): string | null {
  return channel === 'email' ? voter.email : voter.phone;
}

/**
 * EXACTLY ONE channel per voter: the first channel in priority order the voter has
 * an address for, skipping channels already tried. Returns null when none remain.
 */
export function pickChannel(voter: Addressable, order: readonly Channel[], tried: readonly Channel[] = []): Channel | null {
  for (const c of order) if (!tried.includes(c) && addressFor(voter, c)) return c;
  return null;
}

/** Human reason a voter is "not reachable" for an election's channels. */
export function unreachableReason(voter: Addressable, order: readonly Channel[]): string | null {
  if (pickChannel(voter, order)) return null;
  const needsPhone = order.every((c) => c === 'sms' || c === 'whatsapp');
  const needsEmail = order.every((c) => c === 'email');
  if (needsPhone) return `no phone number for a ${order.map((c) => CHANNEL_LABEL[c]).join('/')}-only election`;
  if (needsEmail) return 'no email address for an email-only election';
  return 'no address on any selected channel';
}

/** Channels a voter could receive an OTP on (voter picks; default is the first by priority). */
export function otpChannelsFor(identifierKind: 'email' | 'phone', order: readonly Channel[]): Channel[] {
  return order.filter((c) => (identifierKind === 'email' ? c === 'email' : c === 'sms' || c === 'whatsapp'));
}

/** Pre-send breakdown: how many voters go on each channel, how many are unreachable, worst-case cost. */
export function planDelivery(voters: Addressable[], order: readonly Channel[]) {
  const perChannel: Record<Channel, number> = { email: 0, sms: 0, whatsapp: 0 };
  let unreachable = 0;
  let worstCase = 0;
  for (const v of voters) {
    const c = pickChannel(v, order);
    if (!c) {
      unreachable++;
      continue;
    }
    perChannel[c]++;
    worstCase += order.filter((x) => addressFor(v, x)).length; // every voter falls through every channel
  }
  return { perChannel, unreachable, worstCaseMessages: worstCase };
}

/** Backoff after retryable failures: 5m, 30m, 2h; max 4 attempts. */
export const RETRY_DELAYS_MS = [5 * 60_000, 30 * 60_000, 2 * 3_600_000];
export const MAX_ATTEMPTS = 4;
export const retryDelayMs = (attemptsSoFar: number) => RETRY_DELAYS_MS[Math.min(attemptsSoFar - 1, RETRY_DELAYS_MS.length - 1)] ?? RETRY_DELAYS_MS[2]!;

export type FailureAction = 'retry' | 'fallback' | 'wait_quota' | 'failed' | 'unknown';

/**
 * Decide what happens after a send attempt failed.
 *  - quotaExceeded: NEVER fall back (a quota hit must not spill onto a paid channel); leave queued.
 *  - retryable with attempts left: retry on the same channel.
 *  - safeToFallback=false: never switch channels after an ambiguous outcome.
 *  - otherwise: next eligible channel, else failed.
 */
export function onFailure(
  r: { retryable: boolean; quotaExceeded?: boolean; safeToFallback?: boolean },
  attemptsAfter: number,
  hasNextChannel: boolean,
): FailureAction {
  if (r.quotaExceeded) return 'wait_quota';
  // An ambiguous provider outcome must not be automatically retried or moved
  // to another channel. A human must reconcile it against provider logs.
  if (r.safeToFallback === false) return 'unknown';
  if (r.retryable && attemptsAfter < MAX_ATTEMPTS) return 'retry';
  return hasNextChannel ? 'fallback' : 'failed';
}

/** Daily budget split: bulk may use budget - reserve; OTPs may use everything. */
export function remainingBudget(budget: number, reservePct: number, sentToday: number, kind: 'bulk' | 'otp'): number {
  const reserve = kind === 'bulk' ? Math.floor((budget * Math.min(100, Math.max(0, reservePct))) / 100) : 0;
  return Math.max(0, budget - reserve - sentToday);
}
