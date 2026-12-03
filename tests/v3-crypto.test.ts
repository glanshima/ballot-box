import { beforeAll, describe, expect, it } from 'vitest';
import {
  ACCESS_CODE_CHARSET, decrypt, encrypt, generateAccessCode, generateOtp, hashAccessCode, identifierHash,
  normaliseAccessCode, otpHash, safeEqual, signPayload, verifyAccessCode, verifyPayload,
} from '@/lib/crypto';

beforeAll(() => {
  process.env.HASH_PEPPER = 'test-pepper-0123456789abcdef';
  process.env.APP_ENCRYPTION_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
});

describe('crypto', () => {
  it('access codes use the unambiguous charset, length 10', () => {
    for (let i = 0; i < 200; i++) {
      const c = generateAccessCode();
      expect(c).toHaveLength(10);
      expect([...c].every((ch) => ACCESS_CODE_CHARSET.includes(ch))).toBe(true);
    }
    expect(ACCESS_CODE_CHARSET).not.toMatch(/[01OIL]/);
  });
  it('scrypt hash verifies, is salted, and normalises case/spaces/dashes', async () => {
    const h1 = await hashAccessCode('ABCD2345EF');
    const h2 = await hashAccessCode('ABCD2345EF');
    expect(h1).not.toBe(h2);
    expect(await verifyAccessCode('abcd-2345 ef', h1)).toBe(true);
    expect(await verifyAccessCode('ABCD2345EG', h1)).toBe(false);
    expect(normaliseAccessCode('ab-cd 12')).toBe('ABCD12');
  });
  it('OTP is 6 digits and its hash is bound to election + identifier', () => {
    expect(generateOtp()).toMatch(/^\d{6}$/);
    const a = otpHash('e1', 'a@x.com', '123456');
    expect(a).toBe(otpHash('e1', 'a@x.com', '123456'));
    expect(a).not.toBe(otpHash('e2', 'a@x.com', '123456'));
    expect(a).not.toBe(otpHash('e1', 'b@x.com', '123456'));
    expect(identifierHash('e1', 'a@x.com')).not.toBe(identifierHash('e2', 'a@x.com'));
  });
  it('AES-GCM round-trips and rejects tampering', () => {
    const blob = encrypt('secret-token');
    expect(decrypt(blob)).toBe('secret-token');
    const parts = blob.split('.');
    parts[2] = Buffer.from('tampered').toString('base64url');
    expect(() => decrypt(parts.join('.'))).toThrow();
  });
  it('signed payloads reject tampering and wrong keys', () => {
    const t = signPayload({ a: 1 }, 'k1-0123456789abcdef');
    expect(verifyPayload(t, 'k1-0123456789abcdef')).toEqual({ a: 1 });
    expect(verifyPayload(t, 'k2-0123456789abcdef')).toBeNull();
    expect(verifyPayload(t.replace(/^./, 'X'), 'k1-0123456789abcdef')).toBeNull();
  });
  it('safeEqual handles length mismatch', () => {
    expect(safeEqual('a', 'a')).toBe(true);
    expect(safeEqual('a', 'ab')).toBe(false);
  });
});
