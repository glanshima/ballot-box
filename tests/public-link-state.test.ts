import { describe, expect, it } from 'vitest';
import type { Election } from '@/lib/db/schema';
import { nominationLinkAvailability } from '@/lib/public-link-state';

const now = new Date('2026-12-07T12:00:00.000Z');
const baseElection = {
  type: 'candidate',
  status: 'draft',
  requireImages: false,
  opensAt: new Date('2026-12-10T12:00:00.000Z'),
  closesAt: new Date('2026-12-10T13:00:00.000Z'),
  nominationsEnabled: true,
  nominationsCloseAt: new Date('2026-12-08T12:00:00.000Z'),
  nominationMode: 'member',
  sharingCategories: { nomination: true },
} as unknown as Election;

describe('nominationLinkAvailability', () => {
  it('blocks a direct link when public nomination sharing is disabled', () => {
    expect(nominationLinkAvailability({ ...baseElection, sharingCategories: {} }, now)).toBe('sharing-disabled');
  });

  it('blocks a direct link when the public nomination window has ended', () => {
    expect(nominationLinkAvailability(baseElection, new Date('2026-12-09T12:00:00.000Z'))).toBe('closed');
  });

  it('allows an enabled candidate nomination link during its configured draft window', () => {
    expect(nominationLinkAvailability(baseElection, now)).toBe('available');
  });
});
