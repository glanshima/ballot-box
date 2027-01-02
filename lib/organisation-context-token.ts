import { createHmac, timingSafeEqual } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error('AUTH_SECRET must be configured to sign organisation context.');
  return value;
}

export function signOrganisationContext(adminId: string, organisationId: string): string {
  if (!UUID.test(organisationId)) throw new Error('Invalid organisation ID.');
  const signature = createHmac('sha256', secret()).update(`${adminId}:${organisationId}`).digest('hex');
  return `${organisationId}.${signature}`;
}

export function verifyOrganisationContext(value: string | undefined, adminId: string): string | null {
  if (!value) return null;
  const separator = value.lastIndexOf('.');
  if (separator < 0) return null;
  const organisationId = value.slice(0, separator);
  const supplied = value.slice(separator + 1);
  if (!UUID.test(organisationId) || !/^[0-9a-f]{64}$/i.test(supplied)) return null;
  const expected = createHmac('sha256', secret()).update(`${adminId}:${organisationId}`).digest();
  const actual = Buffer.from(supplied, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? organisationId : null;
}
