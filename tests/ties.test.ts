import { describe, expect, it } from 'vitest';
import { positionOutcome } from '@/lib/results';

describe('positionOutcome', () => {
  it('marks tied highest vote totals for a single seat', () => {
    expect(positionOutcome([5, 5, 2], 1)).toMatchObject({ tie: true, noResult: false, winnerFlags: [false, false, false] });
  });

  it('does not call a tie when all tied candidates fit the available seats', () => {
    expect(positionOutcome([5, 5, 2], 2)).toMatchObject({ tie: false, winnerFlags: [true, true, false] });
  });

  it('detects a tie at a multi-seat cutoff while keeping clear winners', () => {
    expect(positionOutcome([9, 5, 5, 1], 2)).toMatchObject({ tie: true, winnerFlags: [true, false, false, false] });
  });

  it('reports no result when no candidate receives a vote', () => {
    expect(positionOutcome([0, 0], 1)).toMatchObject({ tie: false, noResult: true, winnerFlags: [false, false] });
  });

  it('does not treat unused seats as a tie when only one contestant receives votes', () => {
    expect(positionOutcome([4, 0], 3)).toMatchObject({ tie: false, noResult: false, winnerFlags: [true, false] });
  });
});
