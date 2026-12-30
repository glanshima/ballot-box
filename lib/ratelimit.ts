import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

type Window = Parameters<typeof Ratelimit.slidingWindow>[1];

const PRESETS = {
  vote: { n: 10, w: '1 m' as Window }, // per IP
  voteToken: { n: 5, w: '1 m' as Window }, // per token hash
  tokenPage: { n: 30, w: '1 m' as Window }, // per IP
  login: { n: 8, w: '10 m' as Window }, // per IP
  loginEmail: { n: 8, w: '10 m' as Window }, // per account
  nominate: { n: 5, w: '10 m' as Window }, // per IP
  upload: { n: 30, w: '10 m' as Window }, // per IP
  otpRequestIp: { n: 5, w: '15 m' as Window }, // per IP
  otpRequestEmail: { n: 5, w: '15 m' as Window }, // per election + email hash
  otpVerifyIp: { n: 10, w: '15 m' as Window }, // per IP
  otpVerifyEmail: { n: 10, w: '15 m' as Window }, // per election + email hash
  emailSend: { n: 6, w: '10 m' as Window }, // per admin sending invitation/consent email batches
  consentSubmit: { n: 10, w: '10 m' as Window }, // per IP answering a consent link
  organisationApplicationIp: { n: 3, w: '1 h' as Window }, // public organisation applications per IP
  organisationApplicationEmail: { n: 2, w: '24 h' as Window }, // public applications per official email
  organisationApplicationVerifyIp: { n: 10, w: '15 m' as Window }, // email verification confirmations per IP
  organisationApplicationCorrectionIp: { n: 5, w: '1 h' as Window },
  organisationApplicationCorrectionRef: { n: 3, w: '24 h' as Window },
  organisationApplicationCorrectionConfirmIp: { n: 10, w: '15 m' as Window },
  api: { n: 60, w: '1 m' as Window }, // generic read endpoints
  passwordReset: { n: 3, w: '1 h' as Window }, // per IP
  passwordResetEmail: { n: 3, w: '1 h' as Window }, // per account
  passwordSubmit: { n: 10, w: '1 h' as Window }, // per IP, valid reset-token submissions
  // ---- v3 shared claim link / venue ----
  claimIdentifyIp: { n: 20, w: '10 m' as Window },
  claimOtpIp: { n: 8, w: '15 m' as Window },
  claimOtpIdentifier: { n: 3, w: '1 h' as Window }, // per election + identifier hash (spec 6.3: 3 sends/hour)
  claimVerifyIp: { n: 15, w: '15 m' as Window },
  claimVerifyIdentifier: { n: 10, w: '15 m' as Window },
  claimCastIp: { n: 10, w: '1 m' as Window },
  claimElection: { n: 600, w: '10 m' as Window }, // per election, all claim endpoints
  presenceIp: { n: 20, w: '5 m' as Window },
  presenceElection: { n: 600, w: '5 m' as Window },
  passRedeemIp: { n: 20, w: '5 m' as Window },
  membershipStartIp: { n: 10, w: '10 m' as Window },
  membershipStartId: { n: 5, w: '1 h' as Window },
  membershipVerifyIp: { n: 15, w: '15 m' as Window },
  membershipVerifyId: { n: 10, w: '15 m' as Window },
} as const;

export type LimitName = keyof typeof PRESETS;

let redis: Redis | null | undefined;
let warned = false;
const limiters = new Map<LimitName, Ratelimit>();

function getLimiter(name: LimitName): Ratelimit | null {
  if (redis === undefined) {
    const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
    redis = url && token ? new Redis({ url, token }) : null;
  }
  if (!redis) {
    if (!warned) {
      console.warn('[ratelimit] Upstash env vars missing: rate limiting is DISABLED (ok for local dev only).');
      warned = true;
    }
    return null;
  }
  let l = limiters.get(name);
  if (!l) {
    const p = PRESETS[name];
    l = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(p.n, p.w),
      prefix: name === 'organisationApplicationCorrectionRef' && process.env.VERCEL_ENV === 'preview' ? 'rl:organisationApplicationCorrectionRef:preview-v2' : `rl:${name}`,
      analytics: false,
    });
    limiters.set(name, l);
  }
  return l;
}

/** Returns true when the request may proceed. Fails OPEN if Redis is unreachable (availability for voters). */
export async function checkLimit(name: LimitName, key: string): Promise<boolean> {
  const limiter = getLimiter(name);
  if (!limiter) return true;
  try {
    const { success } = await limiter.limit(key);
    return success;
  } catch {
    console.error('[ratelimit] backend error; allowing request');
    return true;
  }
}

/**
 * Fails CLOSED. Required for endpoints that send email or accept uploads: if the
 * limiter is missing or unreachable, the request is refused.
 */
export async function checkLimitClosed(name: LimitName, key: string): Promise<boolean> {
  const limiter = getLimiter(name);
  if (!limiter) return false;
  try {
    const { success } = await limiter.limit(key);
    return success;
  } catch {
    console.error('[ratelimit] backend error; refusing request');
    return false;
  }
}

export function getClientIp(headers: Headers): string {
  const fwd = headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]!.trim();
  return headers.get('x-real-ip') ?? 'unknown';
}

/**
 * Claim / OTP / access-code / vote endpoints: FAIL CLOSED in production (missing or unreachable
 * Upstash refuses the request); outside production a missing limiter is a no-op for local dev.
 */
export async function checkLimitProd(name: LimitName, key: string): Promise<boolean> {
  const prod = process.env.NODE_ENV === 'production';
  const limiter = getLimiter(name);
  if (!limiter) return !prod;
  try {
    return (await limiter.limit(key)).success;
  } catch {
    console.error('[ratelimit] backend error');
    return !prod;
  }
}

/** Fixed-window counter (e.g. per-election daily OTP cap). Returns the new count, or null if Redis is unavailable. */
export async function bumpCounter(key: string, ttlSeconds: number): Promise<number | null> {
  getLimiter('api'); // ensures the Redis client is initialised
  if (!redis) return null;
  try {
    const n = await redis.incr(`cap:${key}`);
    if (n === 1) await redis.expire(`cap:${key}`, ttlSeconds);
    return n;
  } catch {
    return null;
  }
}
