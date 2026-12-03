import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { requireSecret, signPayload, verifyPayload } from './crypto';
import { getDb } from './db/client';
import { elections } from './db/schema';

export const CLAIM_COOKIE = 'bb_claim';
export const CLAIM_TTL_SECONDS = 45 * 60;
/** Cookies have one Path each, so the same signed value is set for the page path and the API path. */
export const CLAIM_COOKIE_PATHS = ['/vote/s', '/api/vote/claim'] as const;

export type ClaimClaims = {
  purpose: 'vote-claim';
  electionId: string;
  voterId: string;
  v: number; // public_token_version at issue time
  exp: number;
  nonce: string;
};

export const makeClaimSession = (electionId: string, voterId: string, version: number, nowMs = Date.now()) =>
  signPayload(
    { purpose: 'vote-claim', electionId, voterId, v: version, exp: nowMs + CLAIM_TTL_SECONDS * 1000, nonce: randomBytes(12).toString('base64url') } satisfies ClaimClaims,
    requireSecret('CLAIM_SESSION_SECRET'),
  );

/** Pure signature + expiry check. Version/election state is checked separately against the DB. */
export function readClaimSession(token: string | undefined, nowMs = Date.now(), key = requireSecret('CLAIM_SESSION_SECRET')): ClaimClaims | null {
  if (!token) return null;
  const c = verifyPayload<ClaimClaims>(token, key);
  if (!c || c.purpose !== 'vote-claim' || c.exp <= nowMs) return null;
  return c;
}

/**
 * Full validation: rotating/disabling the shared link (version mismatch / disabled)
 * or closing the election invalidates every outstanding session.
 */
export async function validateClaimSession(token: string | undefined): Promise<ClaimClaims | null> {
  const c = readClaimSession(token);
  if (!c) return null;
  const [e] = await getDb()
    .select({ enabled: elections.sharedVotingEnabled, version: elections.publicTokenVersion, status: elections.status })
    .from(elections)
    .where(and(eq(elections.id, c.electionId)))
    .limit(1);
  if (!e || !e.enabled || e.version !== c.v || e.status !== 'open') return null;
  return c;
}

export const sessionCookieHeaders = (value: string | null): string[] =>
  CLAIM_COOKIE_PATHS.map(
    (path) => `${CLAIM_COOKIE}=${value ?? ''}; Path=${path}; HttpOnly; Secure; SameSite=Strict; ${value ? `Max-Age=${CLAIM_TTL_SECONDS}` : 'Max-Age=0'}`,
  );
