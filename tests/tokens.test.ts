import { describe, expect, it } from 'vitest';
import { deriveMessageToken, generateToken, hashToken, TOKEN_REGEX, verifyToken } from '@/lib/tokens';

describe('tokens', () => {
  it('generates 32 random bytes as 43 URL-safe chars', () => {
    const t = generateToken();
    expect(t).toMatch(TOKEN_REGEX);
    expect(Buffer.from(t, 'base64url')).toHaveLength(32);
    expect(generateToken()).not.toBe(t);
  });

  it('derives stable, scoped voter tokens for outbox retries', () => {
    const previous = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = 'test-auth-secret-that-is-long-enough';
    try {
      const first = deriveMessageToken('election:voter:invitation:1');
      const retry = deriveMessageToken('election:voter:invitation:1');
      const otherMessage = deriveMessageToken('election:voter:reminder:2');
      expect(first).toMatch(TOKEN_REGEX);
      expect(first).toBe(retry);
      expect(otherMessage).not.toBe(first);
      expect(verifyToken(first, hashToken(first))).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = previous;
    }
  });

  it('hashes with SHA-256 hex (64 chars) and is deterministic', () => {
    const t = generateToken();
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toBe(t);
  });

  it('verifies the right token and rejects others', () => {
    const t = generateToken();
    const h = hashToken(t);
    expect(verifyToken(t, h)).toBe(true);
    expect(verifyToken(generateToken(), h)).toBe(false);
    expect(verifyToken(t, 'not-hex')).toBe(false);
  });

  it('rejects malformed tokens before any lookup', () => {
    expect(TOKEN_REGEX.test('short')).toBe(false);
    expect(TOKEN_REGEX.test('a'.repeat(43) + '!')).toBe(false);
  });
});
