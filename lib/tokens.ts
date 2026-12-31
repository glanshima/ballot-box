import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** 32 random bytes, URL-safe base64 (43 chars, no padding). */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Derive a stable voter link token for one logical outbox message. The HMAC key
 * stays server-side; the outbox idempotency key scopes retries to the same token.
 * Domain separation prevents this value being reused for another HMAC purpose.
 */
export function deriveMessageToken(scope: string): string {
  const pepper = process.env.HASH_PEPPER;
  if (!pepper || pepper.length < 16) throw new Error('HASH_PEPPER is not set (min 16 characters).');
  return createHmac('sha256', pepper).update(`ballotbox:voter-message-token:v1:${scope}`, 'utf8').digest('base64url');
}

/** SHA-256 hex. Only this hash is stored; the raw token lives only in the email / CSV export. */
export function hashToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/** Constant-time comparison of a raw token against a stored hash. */
export function verifyToken(raw: string, storedHash: string): boolean {
  const a = Buffer.from(hashToken(raw), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Cheap shape check so garbage never reaches the database. */
export const TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;
