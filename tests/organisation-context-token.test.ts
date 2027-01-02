import { afterEach, describe, expect, it } from 'vitest';
import { signOrganisationContext, verifyOrganisationContext } from '@/lib/organisation-context-token';

const previousSecret = process.env.AUTH_SECRET;

describe('signed organisation context', () => {
  afterEach(() => {
    if (previousSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previousSecret;
  });

  it('round-trips a context bound to one administrator', () => {
    process.env.AUTH_SECRET = 'unit-test-secret-that-is-at-least-32-characters-long';
    const adminId = '11111111-1111-4111-8111-111111111111';
    const organisationId = '22222222-2222-4222-8222-222222222222';
    const signed = signOrganisationContext(adminId, organisationId);
    expect(verifyOrganisationContext(signed, adminId)).toBe(organisationId);
    expect(verifyOrganisationContext(signed, '33333333-3333-4333-8333-333333333333')).toBeNull();
  });

  it('rejects tampered and malformed context values', () => {
    process.env.AUTH_SECRET = 'unit-test-secret-that-is-at-least-32-characters-long';
    const adminId = '11111111-1111-4111-8111-111111111111';
    const organisationId = '22222222-2222-4222-8222-222222222222';
    const signed = signOrganisationContext(adminId, organisationId);
    expect(verifyOrganisationContext(signed.replace(/.$/, '0'), adminId)).toBeNull();
    expect(verifyOrganisationContext('not-a-context', adminId)).toBeNull();
    expect(verifyOrganisationContext(undefined, adminId)).toBeNull();
  });
});
