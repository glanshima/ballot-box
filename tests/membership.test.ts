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

  it('accepts exactly one Member and one Spouse sharing an ID when enabled', () => {
    const rows = parseMembershipCsv(
      'membershipNumber,memberStatus,fullName,email,phone\nA01,Member,Ann,ann@example.com,+2349031234567\nA01,Spouse,Ben,ben@example.com,+2349031234568\n',
      { existing: new Set(), format: 'alphanumeric', maxLength: 8, requireEmail: false, requirePhone: false,
        sharedEnabled: true, relationshipMode: 'strict', existingGroups: new Map(), existingContacts: new Set() },
    );
    expect(rows.map((row) => row.status)).toEqual(['valid', 'valid']);
    expect(rows.map((row) => row.memberRole)).toEqual(['member', 'spouse']);
    expect(rows[1]?.relationshipPending).toBe(true);
  });

  it('rejects an orphan spouse and repeated primary records', () => {
    const orphan = parseMembershipCsv(
      'membershipNumber,memberStatus,fullName,email,phone\nA01,Spouse,Ben,ben@example.com,+2349031234568\n',
      { existing: new Set(), format: 'alphanumeric', maxLength: 8, requireEmail: false, requirePhone: false, sharedEnabled: true, existingGroups: new Map() },
    );
    expect(orphan[0]?.status).toBe('invalid');
    expect(orphan[0]?.reason).toMatch(/matching primary Member/);

    const duplicateMembers = parseMembershipCsv(
      'membershipNumber,memberStatus,fullName,email,phone\nA01,Member,Ann,ann@example.com,+2349031234567\nA01,Member,Anne,anne@example.com,+2349031234568\n',
      { existing: new Set(), format: 'alphanumeric', maxLength: 8, requireEmail: false, requirePhone: false, sharedEnabled: true, existingGroups: new Map() },
    );
    expect(duplicateMembers.every((row) => row.status === 'duplicate')).toBe(true);
  });

  it('pairs a spouse with an existing primary record and blocks a second spouse', () => {
    const existingGroups = new Map([['a01', { memberId: 'primary-id', hasMember: true, hasSpouse: false }]]);
    const spouse = parseMembershipCsv(
      'membershipNumber,memberStatus,fullName,email,phone\nA01,Spouse,Ben,ben@example.com,+2349031234568\n',
      { existing: new Set(['a01']), format: 'alphanumeric', maxLength: 8, requireEmail: false, requirePhone: false,
        sharedEnabled: true, relationshipMode: 'relaxed', existingGroups, existingContacts: new Set() },
    );
    expect(spouse[0]?.status).toBe('valid');
    expect(spouse[0]?.relationshipPending).toBe(false);

    const secondPair = parseMembershipCsv(
      'membershipNumber,memberStatus,fullName,email,phone\nA01,Member,Ann,ann@example.com,+2349031234567\nA01,Spouse,Ben,ben@example.com,+2349031234568\nA01,Spouse,Bea,bea@example.com,+2349031234569\n',
      { existing: new Set(), format: 'alphanumeric', maxLength: 8, requireEmail: false, requirePhone: false, sharedEnabled: true, existingGroups: new Map() },
    );
    expect(secondPair.every((row) => row.status === 'duplicate')).toBe(true);
  });

  it('rejects a spouse when either contact is shared or missing', () => {
    const rows = parseMembershipCsv(
      'membershipNumber,memberStatus,fullName,email,phone\nA01,Member,Ann,ann@example.com,+2349031234567\nA01,Spouse,Ben,ann@example.com,+2349031234568\n',
      { existing: new Set(), format: 'alphanumeric', maxLength: 8, requireEmail: false, requirePhone: false, sharedEnabled: true, existingGroups: new Map() },
    );
    expect(rows[1]?.status).toBe('invalid');
    expect(rows[1]?.reason).toMatch(/already used/);

    const missingContact = parseMembershipCsv(
      'membershipNumber,memberStatus,fullName,email,phone\nA01,Member,Ann,ann@example.com,+2349031234567\nA01,Spouse,Ben,ben@example.com,\n',
      { existing: new Set(), format: 'alphanumeric', maxLength: 8, requireEmail: false, requirePhone: false, sharedEnabled: true, existingGroups: new Map() },
    );
    expect(missingContact[1]?.status).toBe('invalid');
    expect(missingContact[1]?.reason).toMatch(/both a unique email and a unique phone/);

    const existingContact = parseMembershipCsv(
      'membershipNumber,memberStatus,fullName,email,phone\nB01,Member,Bea,bea@example.com,+2349031234568\n',
      { existing: new Set(), format: 'alphanumeric', maxLength: 8, requireEmail: false, requirePhone: false,
        sharedEnabled: true, existingGroups: new Map(), existingContacts: new Set(['email:bea@example.com']) },
    );
    expect(existingContact[0]?.status).toBe('invalid');
  });

  it('masks a phone while preserving a short prefix and suffix', () => {
    expect(maskPhone('+234 903 456 7843')).toBe('+234***43');
  });
});
