import { decrypt, encrypt, pepperHmac } from '@/lib/crypto';

export type MembershipNumberFormat = 'numeric' | 'alphanumeric';

export function normalizeMembershipNumber(raw: string, format: MembershipNumberFormat, maxLength: number): string {
  const value = raw.trim();
  if (!value) throw new Error('Membership number is required.');
  if (value.length > maxLength) throw new Error(`Membership number must be ${maxLength} characters or fewer.`);
  const pattern = format === 'numeric' ? /^[0-9]+$/ : /^[A-Za-z0-9]+$/;
  if (!pattern.test(value)) {
    throw new Error(format === 'numeric'
      ? 'Use numbers only for this election’s membership numbers.'
      : 'Use letters and numbers only for this election’s membership numbers.');
  }
  return value;
}

/** Case-insensitive identity for alphanumeric numbers; numeric strings retain leading zeroes. */
export function membershipNumberKey(value: string, format: MembershipNumberFormat): string {
  return format === 'alphanumeric' ? value.toLowerCase() : value;
}

export function membershipNumberHash(electionId: string, value: string, format: MembershipNumberFormat): string {
  return pepperHmac(`membership-number|${electionId}|${membershipNumberKey(value, format)}`);
}

export const encryptMembershipNumber = (value: string) => encrypt(value);
export const decryptMembershipNumber = (value: string) => decrypt(value);
export function tryDecryptMembershipNumber(value: string): string | null {
  try { return decryptMembershipNumber(value); } catch { return null; }
}

export function maskPhone(phone: string): string {
  const compact = phone.replace(/[^+0-9]/g, '');
  if (compact.length <= 4) return '••••';
  return `${compact.slice(0, 4)}***${compact.slice(-2)}`;
}

export type MembershipImportRow = {
  line: number;
  membershipNumber: string | null;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  memberRole: 'member' | 'spouse';
  relationshipPending?: boolean;
  status: 'valid' | 'invalid' | 'duplicate' | 'existing';
  reason?: string;
};
