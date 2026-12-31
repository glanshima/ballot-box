import { eq } from 'drizzle-orm';
import { appUrl } from './env';
import { getDb } from './db/client';
import { voters } from './db/schema';
import { deriveMessageToken, generateToken, hashToken } from './tokens';

/**
 * Create a fresh token for a voter and store ONLY its hash (rotating any previous
 * token, which stops working immediately). Returns the raw link: the single
 * place a raw token exists is the caller's email / CSV export.
 */
export async function issueToken(voterId: string, expiresAt: Date, status: 'pending' | 'sent' | 'failed' | 'exported' = 'pending') {
  const raw = generateToken();
  await getDb()
    .update(voters)
    .set({ tokenHash: hashToken(raw), tokenExpiresAt: expiresAt, inviteStatus: status })
    .where(eq(voters.id, voterId));
  return { raw, link: `${appUrl()}/vote/${raw}` };
}

/**
 * Recreate the same voter link on every retry of one outbox message. Only the
 * hash is persisted, just like ordinary invitation tokens; the raw value is
 * deterministically recoverable from the server-side HASH_PEPPER and message key.
 */
export async function issueMessageToken(
  voterId: string,
  expiresAt: Date,
  idempotencyKey: string,
) {
  const raw = deriveMessageToken(idempotencyKey);
  await getDb()
    .update(voters)
    .set({ tokenHash: hashToken(raw), tokenExpiresAt: expiresAt, inviteStatus: 'pending' })
    .where(eq(voters.id, voterId));
  return { raw, link: `${appUrl()}/vote/${raw}` };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
