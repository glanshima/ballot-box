import { describe, expect, it } from 'vitest';
import { parseMembershipCsv } from '@/lib/csv';
import { maskPhone, membershipNumberKey, normalizeMembershipNumber } from '@/lib/membership/identity';

describe('membership identity', () => {
  it('validates numeric and alphanumeric election formats and length', () => {
    expect(normalizeMembershipNumber(' 00123 ', 'numeric', 5)).toBe('00123');
    expect(() => normalizeMembershipNumber('12A', 'numeric', 8)).toThrow();
    expect(() => normalizeMembershipNumber('123456', 'numeric', 5)).toThrow();
    expect(normalizeMembershipNumber('Ab09', 'alphanumeric', 4)).toBe('Ab09');
    expect(membershipNumberKey('Ab09', 'alphanumeric')).toBe('ab09');
    expect(membershipNumberKey('001', 'numeric')).toBe('001');
  });

  it('parses a register CSV and flags duplicates/existing members', () => {
    const rows = parseMembershipCsv(
      'membershipNumber,fullName,email,phone\nA01,Ann,ann@example.com,\nA01,Duplicate,,\nOLD,Old,,\n12!,Bad,,\n',
      { existing: new Set(['old']), format: 'alphanumeric', maxLength: 8, requireEmail: false, requirePhone: false },
    );
    expect(rows.map((row) => row.status)).toEqual(['valid', 'duplicate', 'existing', 'invalid']);
  });

  it('masks a phone while preserving a short prefix and suffix', () => {
    expect(maskPhone('+234 903 456 7843')).toBe('+234***43');
  });
});
