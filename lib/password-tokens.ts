import { and, eq, gt, isNull } from 'drizzle-orm';
import { getDb } from './db/client';
import { adminPasswordTokens } from './db/schema';
import { generateToken, hashToken, TOKEN_REGEX } from './tokens';

export const PASSWORD_TOKEN_TTL_MS = 30 * 60 * 1000;

export type PasswordTokenPurpose = 'reset' | 'invite';

/** Issues a token and invalidates any unused ones for that admin. Returns the raw token (shown once). */
export async function issuePasswordToken(adminId: string, purpose: PasswordTokenPurpose): Promise<string> {
  const db = getDb();
  const raw = generateToken();
  await db
    .delete(adminPasswordTokens)
    .where(and(eq(adminPasswordTokens.adminId, adminId), isNull(adminPasswordTokens.usedAt)));
  await db.insert(adminPasswordTokens).values({
    adminId,
    tokenHash: hashToken(raw),
    purpose,
    expiresAt: new Date(Date.now() + PASSWORD_TOKEN_TTL_MS),
  });
  return raw;
}

/**
 * Checks whether a token may be presented without changing its state.
 * The actual one-time redemption remains enforced atomically by consumePasswordToken.
 */
export async function isPasswordTokenUsable(raw: string): Promise<boolean> {
  if (!TOKEN_REGEX.test(raw)) return false;

  const [row] = await getDb()
    .select({ id: adminPasswordTokens.id })
    .from(adminPasswordTokens)
    .where(
      and(
        eq(adminPasswordTokens.tokenHash, hashToken(raw)),
        isNull(adminPasswordTokens.usedAt),
        gt(adminPasswordTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return Boolean(row);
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
