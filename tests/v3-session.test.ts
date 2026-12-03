import { beforeAll, describe, expect, it } from 'vitest';
import { makeClaimSession, readClaimSession } from '@/lib/claim-session';
import { lockoutMinutes } from '@/lib/vote-claim';
import { effectiveStatus } from '@/lib/election-rules';
import { claimStartSchema, claimVerifySchema } from '@/lib/validators';

beforeAll(() => {
  process.env.CLAIM_SESSION_SECRET = 'claim-secret-0123456789';
});

describe('claim session', () => {
  it('round-trips, expires, and rejects other secrets', () => {
    const t = makeClaimSession('e1', 'v1', 3, 1000);
    expect(readClaimSession(t, 2000)).toMatchObject({ electionId: 'e1', voterId: 'v1', v: 3 });
    expect(readClaimSession(t, 1000 + 46 * 60_000)).toBeNull();
    expect(readClaimSession(t, 2000, 'different-secret-0123456')).toBeNull();
    expect(readClaimSession(undefined)).toBeNull();
  });
});

describe('lockout and status', () => {
  it('lockout doubles from 15 min and caps at 24h', () => {
    expect([0, 1, 2, 3].map(lockoutMinutes)).toEqual([15, 30, 60, 120]);
    expect(lockoutMinutes(20)).toBe(24 * 60);
  });
  it('effectiveStatus is computed from the clock, not the cron', () => {
    const closesAt = new Date('2026-01-01T00:00:00Z');
    expect(effectiveStatus({ status: 'open', closesAt }, new Date('2025-12-31T23:59:59Z'))).toBe('open');
    expect(effectiveStatus({ status: 'open', closesAt }, new Date('2026-01-01T00:00:00Z'))).toBe('closed');
    expect(effectiveStatus({ status: 'published', closesAt }, new Date('2027-01-01T00:00:00Z'))).toBe('published');
  });
});

describe('claim request schemas', () => {
  const token = 'A'.repeat(43);
  it('are strict', () => {
    expect(claimStartSchema.safeParse({ token, identifier: 'a@x.com', action: 'options' }).success).toBe(true);
    expect(claimStartSchema.safeParse({ token, identifier: 'a@x.com', action: 'options', extra: 1 }).success).toBe(false);
    expect(claimVerifySchema.safeParse({ token: 'short', identifier: 'a@x.com', method: 'otp', code: '123456' }).success).toBe(false);
  });
});
