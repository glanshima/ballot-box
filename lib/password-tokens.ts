import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { getDb, rowsOf } from './db/client';
import { adminPasswordTokens } from './db/schema';
import { generateToken, hashToken, TOKEN_REGEX } from './tokens';

export const PASSWORD_TOKEN_TTL_MS = 30 * 60 * 1000;

export type PasswordTokenPurpose = 'reset' | 'invite';

/**
 * Issues a token and invalidates any unused ones for that admin. For a
 * designated System Admin, the database statement itself refuses to replace
 * a token while the organisation setup invitation is sending or unresolved.
 * Stage 8 may pass its own attempt ID so it can issue the token for that
 * exact claimed delivery without opening the guard to other callers.
 */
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

  // Diagnose the rejection without exposing a credential or changing token state.
  const [existing] = await db
    .select({
      usedAt: adminPasswordTokens.usedAt,
      expiresAt: adminPasswordTokens.expiresAt,
    })
    .from(adminPasswordTokens)
    .where(eq(adminPasswordTokens.tokenHash, tokenHash))
    .limit(1);

  const reason = !existing
    ? 'not_found'
    : existing.usedAt
      ? 'already_used'
      : existing.expiresAt.getTime() <= Date.now()
        ? 'expired'
        : 'redemption_race_or_database_condition';
  console.warn('[password-token] redemption rejected', { reason });
  return null;
}
