import { describe, expect, it } from 'vitest';
import { parseElectionCloneSections, validateElectionCloneDependencies, validateElectionCloneSchedule } from '@/lib/election-clone';

const now = new Date('2027-01-01T00:00:00.000Z');

describe('election clone configuration', () => {
  it('accepts an empty section selection and valid section identifiers', () => {
    expect(parseElectionCloneSections([])).toEqual([]);
    expect(parseElectionCloneSections(['information', 'branding'])).toEqual(['information', 'branding']);
  });

  it('rejects unknown or repeated section identifiers', () => {
    expect(() => parseElectionCloneSections(['passwords'])).toThrow();
    expect(() => parseElectionCloneSections(['branding', 'branding'])).toThrow();
  });

  it('requires membership settings when copied verification depends on them', () => {
    expect(validateElectionCloneDependencies({
      sections: ['voterVerification'],
      voterVerificationMethod: 'membership_number',
      nominatorVerificationMethod: 'email',
      contestantVerificationMethod: 'email',
      contestantEligibility: 'legacy',
      sourceNominationsEnabled: false,
      sourceSharedMembershipIdsEnabled: false,
    })).toMatch(/Membership verification/);
    expect(validateElectionCloneDependencies({
      sections: ['voterVerification', 'membershipVerification'],
      voterVerificationMethod: 'membership_number',
      nominatorVerificationMethod: 'email',
      contestantVerificationMethod: 'email',
      contestantEligibility: 'legacy',
      sourceNominationsEnabled: false,
      sourceSharedMembershipIdsEnabled: false,
    })).toBeNull();
    expect(validateElectionCloneDependencies({
      sections: ['contestantVerification'],
      voterVerificationMethod: 'email',
      nominatorVerificationMethod: 'membership_number',
      contestantVerificationMethod: 'email',
      contestantEligibility: 'legacy',
      sourceNominationsEnabled: false,
      sourceSharedMembershipIdsEnabled: false,
    })).toMatch(/Membership verification/);
    expect(validateElectionCloneDependencies({
      sections: ['nomination'],
      voterVerificationMethod: 'email',
      nominatorVerificationMethod: 'email',
      contestantVerificationMethod: 'email',
      contestantEligibility: 'legacy',
      sourceNominationsEnabled: true,
      sourceSharedMembershipIdsEnabled: false,
    })).toMatch(/structure must also be copied/);
    expect(validateElectionCloneDependencies({
      sections: ['membershipVerification'],
      voterVerificationMethod: 'membership_number',
      nominatorVerificationMethod: 'email',
      contestantVerificationMethod: 'email',
      contestantEligibility: 'legacy',
      sourceNominationsEnabled: false,
      sourceSharedMembershipIdsEnabled: true,
    })).toMatch(/Voter verification settings/);
  });

  it('requires new future voting dates and a nomination deadline before voting', () => {
    const future = new Date('2027-02-01T00:00:00.000Z');
    const close = new Date('2027-02-02T00:00:00.000Z');
    expect(validateElectionCloneSchedule({ opensAt: future, closesAt: close, nominationsEnabled: false, nominationsCloseAt: null, now })).toBeNull();
    expect(validateElectionCloneSchedule({ opensAt: now, closesAt: close, nominationsEnabled: false, nominationsCloseAt: null, now })).toMatch(/future opening/);
    expect(validateElectionCloneSchedule({ opensAt: future, closesAt: future, nominationsEnabled: false, nominationsCloseAt: null, now })).toMatch(/after the opening/);
    expect(validateElectionCloneSchedule({ opensAt: future, closesAt: close, nominationsEnabled: true, nominationsCloseAt: null, now })).toMatch(/nomination deadline/);
    expect(validateElectionCloneSchedule({ opensAt: future, closesAt: close, nominationsEnabled: true, nominationsCloseAt: future, now })).toMatch(/before voting opens/);
  });
});
