import { and, count, eq } from 'drizzle-orm';
import { getDb } from './db/client';
import { ballots, options, runoffParticipants, runoffRounds, tieResolutions } from './db/schema';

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
  const abstentions = counts.get(null) ?? 0;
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
    noResult,
    tied: tiedAtCutoff,
    winners,
    options: candidates.map((option) => ({ ...option, votes: counts.get(option.id) ?? 0 })),
  };
}
