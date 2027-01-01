import { and, eq, gt, isNull } from 'drizzle-orm';
import { getDb } from './db/client';
import { adminPasswordTokens } from './db/schema';
import { generateToken, hashToken, TOKEN_REGEX } from './tokens';

export const PASSWORD_TOKEN_TTL_MS = 30 * 60 * 1000;

export type PasswordTokenPurpose = 'reset' | 'invite';
export type PasswordTokenCheck = 'usable' | 'malformed' | 'not_found' | 'already_used' | 'expired';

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
