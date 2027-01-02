import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { getDb, rowsOf } from './db/client';
import { adminPasswordTokens } from './db/schema';
import { generateToken, hashToken, TOKEN_REGEX } from './tokens';

export const PASSWORD_TOKEN_TTL_MS = 30 * 60 * 1000;

export type PasswordTokenPurpose = 'reset' | 'invite';
export type PasswordTokenCheck = 'usable' | 'malformed' | 'not_found' | 'already_used' | 'expired';

/** Issues a token and invalidates any unused ones for that admin. Returns the raw token (shown once). */
export async function issuePasswordToken(
  adminId: string,
  purpose: PasswordTokenPurpose,
  expectedInvitationAttemptId?: string,
): Promise<string> {
  const db = getDb();
  const raw = generateToken();
  const tokenHash = hashToken(raw);
  const expiresAt = new Date(Date.now() + PASSWORD_TOKEN_TTL_MS);
  const inserted = rowsOf<{ id: string }>(await db.execute(sql`
    WITH target AS MATERIALIZED (
      SELECT id, email, role
      FROM admins
      WHERE id = ${adminId}::uuid
      FOR UPDATE
    ), eligible AS MATERIALIZED (
      SELECT target.id
      FROM target
      WHERE target.role <> 'system_admin'
        OR NOT EXISTS (
          SELECT 1
          FROM organisation_applications application
          INNER JOIN organisation_application_invitation_deliveries delivery
            ON delivery.application_id = application.id
          WHERE lower(application.designated_admin_email) = lower(target.email)
            AND delivery.status IN ('sending', 'unknown')
            AND (
              ${expectedInvitationAttemptId ?? null}::uuid IS NULL
              OR delivery.status <> 'sending'
              OR delivery.attempt_id <> ${expectedInvitationAttemptId ?? null}::uuid
            )
        )
    ), removed AS (
      DELETE FROM admin_password_tokens
      WHERE admin_id IN (SELECT id FROM eligible) AND used_at IS NULL
      RETURNING admin_id
    ), created AS (
      INSERT INTO admin_password_tokens (admin_id, token_hash, purpose, expires_at)
      SELECT eligible.id, ${tokenHash}, ${purpose}, ${expiresAt}
      FROM eligible
      WHERE (SELECT count(*) FROM removed) >= 0
      RETURNING id
    )
    SELECT id FROM created
  `));
  if (!inserted.length) {
    throw new Error('A setup invitation is currently sending or has an unresolved delivery outcome. Reconcile it before issuing or changing setup links.');
  }
  return raw;
}

/**
 * Returns a non-secret reason for a presentation failure. This is diagnostic only;
 * consumePasswordToken remains the atomic authority for one-time redemption.
 */
export async function checkPasswordToken(raw: string): Promise<PasswordTokenCheck> {
  if (!TOKEN_REGEX.test(raw)) return 'malformed';

  const [row] = await getDb()
    .select({
      usedAt: adminPasswordTokens.usedAt,
      expiresAt: adminPasswordTokens.expiresAt,
    })
    .from(adminPasswordTokens)
    .where(eq(adminPasswordTokens.tokenHash, hashToken(raw)))
    .limit(1);

  if (!row) return 'not_found';
  if (row.usedAt) return 'already_used';
  if (row.expiresAt.getTime() <= Date.now()) return 'expired';
  return 'usable';
}

/** Backwards-compatible boolean check for callers that only need presentation eligibility. */
export async function isPasswordTokenUsable(raw: string): Promise<boolean> {
  return (await checkPasswordToken(raw)) === 'usable';
}

/**
 * Atomically marks a token used and returns its admin. Null when unknown,
 * expired, or already used. Rejection diagnostics intentionally record only a
 * reason code: never the raw token or its hash.
 */
export async function consumePasswordToken(raw: string): Promise<{ adminId: string; purpose: PasswordTokenPurpose } | null> {
  if (!TOKEN_REGEX.test(raw)) {
    console.warn('[password-token] redemption rejected', { reason: 'malformed' });
    return null;
  }

  const db = getDb();
  const tokenHash = hashToken(raw);
  const [row] = await db
    .update(adminPasswordTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(adminPasswordTokens.tokenHash, tokenHash),
        isNull(adminPasswordTokens.usedAt),
        gt(adminPasswordTokens.expiresAt, new Date()),
      ),
    )
    .returning({ adminId: adminPasswordTokens.adminId, purpose: adminPasswordTokens.purpose });

  if (row) return row;

  const reason = await checkPasswordToken(raw);
  console.warn('[password-token] redemption rejected', { reason });
  return null;
}
