import { and, count, eq, inArray, isNotNull } from 'drizzle-orm';
import { getDb } from './db/client';
import { ballots, options, runoffParticipants, runoffRounds, tieResolutions } from './db/schema';

export type RunoffCandidateResult = {
  optionId: string;
  label: string;
  imageUrl: string | null;
  votes: number;
  percent: number;
};

export type RunoffRoundPresentation = {
  roundNumber: number;
  totalBallots: number;
  abstentions: number;
  participation: number;
  eligibleVoters: number;
  candidates: RunoffCandidateResult[];
};

/** Publicly presentable, approved runoff data; no electorate policy, voter IDs, or tokens. */
export type PublishedRunoffPosition = {
  position: string;
  publishedAt: string;
  winnerOptionIds: string[];
  fixedWinnerOptionIds: string[];
  rounds: RunoffRoundPresentation[];
};

const percentage = (votes: number, totalBallots: number) =>
  totalBallots === 0 ? 0 : Math.round((votes / totalBallots) * 1000) / 10;

export function rankRunoffCandidates<T extends { optionId: string; label: string; votes: number }>(candidates: T[]) {
  return [...candidates].sort((a, b) => b.votes - a.votes || a.optionId.localeCompare(b.optionId) || a.label.localeCompare(b.label));
}

export function buildRunoffCandidateResults(
  candidates: { id: string; label: string; imageUrl: string | null }[],
  counts: Map<string | null, number>,
  totalBallots: number,
) {
  return rankRunoffCandidates(candidates.map((candidate) => {
    const votes = counts.get(candidate.id) ?? 0;
    return { ...candidate, optionId: candidate.id, votes, percent: percentage(votes, totalBallots) };
  }));
}

export async function computeRunoffResult(runoffRoundId: string) {
  const db = getDb();
  const [round] = await db.select().from(runoffRounds).where(eq(runoffRounds.id, runoffRoundId)).limit(1);
  if (!round) return null;
  const [tie] = await db.select().from(tieResolutions).where(eq(tieResolutions.id, round.tieResolutionId)).limit(1);
  if (!tie) return null;
  const contestants = await db.select({ id: options.id, label: options.label, imageUrl: options.imageUrl })
    .from(options).where(and(eq(options.electionId, round.electionId)));
  const candidates = contestants.filter((o) => tie.tiedOptionIds.includes(o.id));
  const ballotsByOption = await db.select({ optionId: ballots.optionId, n: count() }).from(ballots)
    .where(eq(ballots.runoffRoundId, runoffRoundId)).groupBy(ballots.optionId);
  const counts = new Map(ballotsByOption.map((row) => [row.optionId, Number(row.n)]));
  const [participation] = await db.select({ voted: count() }).from(runoffParticipants)
    .where(and(eq(runoffParticipants.runoffRoundId, runoffRoundId), eq(runoffParticipants.hasVoted, true)));
  const abstentions = Number(counts.get(null) ?? 0);
  const totalBallots = [...counts.values()].reduce((sum, votes) => sum + votes, 0);
  const seats = Math.max(1, tie.seats - tie.fixedWinnerOptionIds.length);
  const sorted = candidates.map((c) => counts.get(c.id) ?? 0).sort((a, b) => b - a);
  const cutoff = sorted[Math.min(seats, sorted.length) - 1] ?? 0;
  const aboveCutoff = candidates.filter((c) => (counts.get(c.id) ?? 0) > cutoff).length;
  const tiedAtCutoff = cutoff > 0 && aboveCutoff + candidates.filter((c) => (counts.get(c.id) ?? 0) === cutoff).length > seats;
  const noResult = sorted.length === 0 || sorted.every((n) => n === 0);
  const winners = !noResult && !tiedAtCutoff ? candidates.filter((c) => (counts.get(c.id) ?? 0) >= cutoff) : [];
  return {
    round,
    tie,
    participation: Number(participation?.voted ?? 0),
    abstentions,
    totalBallots,
    noResult,
    tied: tiedAtCutoff,
    winners,
    options: buildRunoffCandidateResults(candidates, counts, totalBallots),
  };
}

/** Loads only closed rounds for runoff outcomes explicitly published by an election manager. */
export async function loadPublishedRunoffResults(electionId: string): Promise<PublishedRunoffPosition[]> {
  const db = getDb();
  const resolutions = await db.select().from(tieResolutions).where(and(
    eq(tieResolutions.electionId, electionId),
    eq(tieResolutions.status, 'resolved'),
    eq(tieResolutions.resolutionMethod, 'runoff'),
    isNotNull(tieResolutions.publishedAt),
  ));
  if (resolutions.length === 0) return [];

  const rounds = await db.select().from(runoffRounds).where(and(
    eq(runoffRounds.electionId, electionId),
    inArray(runoffRounds.tieResolutionId, resolutions.map((resolution) => resolution.id)),
    eq(runoffRounds.status, 'closed'),
  )).orderBy(runoffRounds.roundNumber);

  const resultByRound = new Map(await Promise.all(rounds.map(async (round) => [round.id, await computeRunoffResult(round.id)] as const)));
  return resolutions.flatMap((resolution) => {
    const resolutionRounds = rounds.filter((round) => round.tieResolutionId === resolution.id);
    if (!resolution.publishedAt || resolutionRounds.length === 0) return [];
    const publishedRounds = resolutionRounds.flatMap((round) => {
      const result = resultByRound.get(round.id);
      if (!result) return [];
      return [{
        roundNumber: round.roundNumber,
        totalBallots: result.totalBallots,
        abstentions: result.abstentions,
        participation: result.participation,
        eligibleVoters: round.eligibleVoterCount,
        candidates: result.options.map((option) => ({
          optionId: option.id,
          label: option.label,
          imageUrl: option.imageUrl,
          votes: option.votes,
          percent: option.percent,
        })),
      }];
    });
    if (publishedRounds.length === 0) return [];
    return [{
      position: resolution.position,
      publishedAt: resolution.publishedAt.toISOString(),
      winnerOptionIds: [...resolution.winnerOptionIds].sort(),
      fixedWinnerOptionIds: [...resolution.fixedWinnerOptionIds].sort(),
      rounds: publishedRounds,
    }];
  }).sort((a, b) => a.position.localeCompare(b.position));
}
