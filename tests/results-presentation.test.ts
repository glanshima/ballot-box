import { describe, expect, it } from 'vitest';
import { rankOptionResults, resultsPayloadHash, sha256Hex, type ElectionResults } from '@/lib/results';
import { buildRunoffCandidateResults, type PublishedRunoffPosition } from '@/lib/runoff-results';

const results: ElectionResults = {
  positions: [{
    position: 'Chair',
    seats: 1,
    noResult: false,
    options: [
      { optionId: 'z', label: 'Zulu', imageUrl: null, votes: 1, percent: 33.3, isWinner: false },
      { optionId: 'b', label: 'Beta', imageUrl: null, votes: 2, percent: 66.7, isWinner: false },
      { optionId: 'a', label: 'Alpha', imageUrl: null, votes: 2, percent: 66.7, isWinner: false },
    ],
    abstentions: 1,
    totalBallots: 6,
    tie: true,
  }],
  turnout: { voted: 6, total: 10, percent: 60 },
};

const runoff: PublishedRunoffPosition = {
  position: 'Chair',
  publishedAt: '2026-12-01T12:00:00.000Z',
  winnerOptionIds: ['candidate-a'],
  fixedWinnerOptionIds: [],
  rounds: [{
    roundNumber: 1,
    totalBallots: 3,
    abstentions: 1,
    participation: 3,
    eligibleVoters: 5,
    candidates: [
      { optionId: 'candidate-b', label: 'Candidate B', imageUrl: null, votes: 0, percent: 0 },
      { optionId: 'candidate-a', label: 'Candidate A', imageUrl: null, votes: 2, percent: 66.7 },
    ],
  }],
};

describe('results presentation data', () => {
  it('ranks by descending votes deterministically without mutating input', () => {
    const original = [...results.positions[0]!.options];
    const ranked = rankOptionResults(original);
    expect(ranked.map((option) => option.optionId)).toEqual(['a', 'b', 'z']);
    expect(original.map((option) => option.optionId)).toEqual(['z', 'b', 'a']);
  });

  it('calculates runoff percentages from that round including abstentions', () => {
    const candidates = [
      { id: 'candidate-a', label: 'Candidate A', imageUrl: null },
      { id: 'candidate-b', label: 'Candidate B', imageUrl: null },
    ];
    const candidateResults = buildRunoffCandidateResults(candidates, new Map([['candidate-a', 2], [null, 1]]), 3);
    expect(candidateResults.map((candidate) => [candidate.optionId, candidate.votes, candidate.percent])).toEqual([
      ['candidate-a', 2, 66.7],
      ['candidate-b', 0, 0],
    ]);
    expect(candidateResults.every((candidate) => Number.isFinite(candidate.percent))).toBe(true);
  });

  it('preserves the previous v1 hash when no runoff payload is supplied', () => {
    expect(resultsPayloadHash('election-1', results)).toBe(sha256Hex(JSON.stringify({ electionId: 'election-1', results })));
  });

  it('hashes canonical round-separated data deterministically and changes when runoff data changes', () => {
    const reversed = { ...runoff, rounds: [{ ...runoff.rounds[0]!, candidates: [...runoff.rounds[0]!.candidates].reverse() }] };
    const a = resultsPayloadHash('election-1', results, [runoff]);
    expect(a).toBe(resultsPayloadHash('election-1', results, [reversed]));
    expect(a).not.toBe(resultsPayloadHash('election-1', results, [{
      ...runoff,
      rounds: [{ ...runoff.rounds[0]!, candidates: runoff.rounds[0]!.candidates.map((candidate) => candidate.optionId === 'candidate-a' ? { ...candidate, votes: 1, percent: 33.3 } : candidate) }],
    }]));
  });
});
