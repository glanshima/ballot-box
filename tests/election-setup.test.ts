import { describe, expect, it } from 'vitest';
import { getAdminContextLinks, getManagementTabs, parseDraftStep } from '@/lib/election-setup';

describe('election setup navigation', () => {
  it('normalizes invalid wizard step values to the first step', () => {
    expect(parseDraftStep(undefined)).toBe(1);
    expect(parseDraftStep('0')).toBe(1);
    expect(parseDraftStep('6')).toBe(1);
    expect(parseDraftStep('3')).toBe(3);
  });

  it('labels ballot management according to election type and pending reviews', () => {
    const baseElection = {
      status: 'open' as const,
      nominationsEnabled: true,
      nominationMode: 'member' as const,
      votingLocation: 'anywhere' as const,
    };
    expect(getManagementTabs({ election: { ...baseElection, type: 'candidate' }, pendingCount: 2 })[1]).toEqual({
      href: '/options', label: 'Candidates', badge: 2,
    });
    expect(getManagementTabs({ election: { ...baseElection, type: 'poll' }, pendingCount: 0 })[1]).toEqual({
      href: '/options', label: 'Ballot Options', badge: undefined,
    });
  });

  it('shows contextual administration routes only when relevant', () => {
    const baseElection = {
      votingLocation: 'anywhere' as const,
      nominationsEnabled: true,
      type: 'candidate' as const,
      nominationMode: 'self' as const,
    };
    expect(getAdminContextLinks({ election: baseElection, superAdmin: false, membershipRoles: [] }).map((x) => x.href))
      .toEqual(['/nominations', '/access']);
    expect(getAdminContextLinks({
      election: { ...baseElection, votingLocation: 'venue_only' },
      superAdmin: true,
      membershipRoles: [],
    }).map((x) => x.href)).toEqual(['/members', '/nominations', '/access', '/venue-screen', '/admins']);
  });
});
