import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(16),
  // Bootstrap only: scripts/bootstrap-admin.ts seeds the first super admin from these.
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD_HASH: z.string().min(20).optional(),
  APP_URL: z.string().url(),
  ELECTION_ENTITLEMENT_AMOUNT_MINOR: z.string().optional(),
  ELECTION_ENTITLEMENT_CURRENCY: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  EMAIL_FROM_NAME: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  // ---- v3 (validated at use by lib/crypto requireSecret / providers; optional so legacy deployments boot) ----
  HASH_PEPPER: z.string().min(16).optional(),
  APP_ENCRYPTION_KEY: z.string().optional(),
  CLAIM_SESSION_SECRET: z.string().min(16).optional(),
  VENUE_PASS_SECRET: z.string().min(16).optional(),
  DEFAULT_COUNTRY_CALLING_CODE: z.string().optional(),
  EMAIL_PROVIDER: z.enum(['resend', 'brevo', 'console']).optional(),
  EMAIL_BULK_PROVIDER: z.enum(['resend', 'brevo']).optional(),
  EMAIL_FALLBACK_PROVIDER: z.enum(['resend', 'brevo']).optional(),
  BREVO_API_KEY: z.string().optional(),
  SMS_PROVIDER: z.string().optional(),
  SMS_API_KEY: z.string().optional(),
  SMS_SENDER_ID: z.string().optional(),
  WHATSAPP_PROVIDER: z.string().optional(),
  WHATSAPP_API_KEY: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_OTP_TEMPLATE: z.string().optional(),
  WHATSAPP_INVITE_TEMPLATE: z.string().optional(),
  EMAIL_DAILY_BUDGET: z.string().optional(),
  SMS_DAILY_BUDGET: z.string().optional(),
  WHATSAPP_DAILY_BUDGET: z.string().optional(),
  OTP_RESERVE_PCT: z.string().optional(),
});

export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

/** Validated lazily (first use at runtime) so `next build` works without secrets. */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid or missing environment variables: ${names}`);
  }
  cached = parsed.data;
  return cached;
}

export function appUrl() {
  const env = getEnv();
  // Preview links must stay on the deployment that created them instead of
  // inheriting the Production custom domain from the shared APP_URL setting.
  const previewHost = process.env.VERCEL_URL?.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (process.env.VERCEL_ENV === 'preview' && previewHost) return `https://${previewHost}`;
  return env.APP_URL.replace(/\/+$/, '');
}
