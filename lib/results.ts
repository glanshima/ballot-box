import { createHash } from 'node:crypto';
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { toCsv } from './csv';
import { getDb, rowsOf } from './db/client';
import { effectiveStatus } from './election-rules';
import { getElection, getOptions } from './db/queries';
import { auditLog, ballots, tieResolutions, voters, type Election } from './db/schema';
import { groupOptions } from './voting';
import type { PublishedRunoffPosition } from './runoff-results';

export { rankOptionResults } from './result-presentation';

export type Viewer = 'public' | 'admin';

/**
 * Single source of truth for who may see results. Enforced server-side only.
 *  - draft:      nobody
 *  - open:       admins only, and only if live_results is on
 *  - closed:     admins only
 *  - published:  admins; the public only if results_public is on
 */
export function resultsAccess(
  e: Pick<Election, 'status' | 'resultsPublic' | 'liveResults'>,
  viewer: Viewer,
): 'allow' | 'deny' {
  switch (e.status) {
    case 'draft':
      return 'deny';
    case 'open':
      return viewer === 'admin' && e.liveResults ? 'allow' : 'deny';
    case 'closed':
      return viewer === 'admin' ? 'allow' : 'deny';
    case 'published':
      return viewer === 'admin' || e.resultsPublic ? 'allow' : 'deny';
  }
}

export type OptionResult = {
  optionId: string;
  label: string;
  imageUrl: string | null;
  votes: number;
  percent: number;
  isWinner: boolean;
};
export type PositionResult = {
  position: string | null;
  seats?: number;
  noResult?: boolean;
  options: OptionResult[];
  abstentions: number;
  totalBallots: number;
  tie: boolean;
  resolution?: { status: 'pending' | 'runoff' | 'resolved' | 'vacant' | 'unresolved'; method: string | null; winnerOptionIds: string[]; reason: string | null; publishedAt: Date | null };
};
export type ElectionResults = {
  positions: PositionResult[];
  turnout: { voted: number; total: number; percent: number };
};

const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 1000) / 10);

/** Classify winners at the seat cutoff; a zero-vote position is explicitly no-result. */
export function positionOutcome(counts: number[], seats: number) {
  const availableSeats = Math.max(1, Math.floor(seats || 1));
  const sorted = [...counts].sort((a, b) => b - a);
  const cutoff = sorted[Math.min(availableSeats, sorted.length) - 1] ?? 0;
  const above = cutoff > 0 ? counts.filter((votes) => votes > cutoff).length : 0;
  const atCutoff = cutoff > 0 ? counts.filter((votes) => votes === cutoff).length : 0;
  const tie = cutoff > 0 && above + atCutoff > availableSeats;
  const noResult = counts.length === 0 || counts.every((votes) => votes === 0);
  const winnerFlags = counts.map((votes) => !noResult && (cutoff === 0 ? votes > 0 : votes > cutoff || (votes === cutoff && !tie)));
  return { seats: availableSeats, cutoff, tie, noResult, winnerFlags };
}

/** Server-side tally: ballots per option grouped by position, plus turnout from voters. */
export async function computeResults(electionId: string): Promise<ElectionResults> {
  const db = getDb();
  const opts = await getOptions(electionId);
  const rows = await db
    .select({ position: ballots.position, optionId: ballots.optionId, n: count() })
    .from(ballots)
    .where(and(eq(ballots.electionId, electionId), isNull(ballots.runoffRoundId)))
    .groupBy(ballots.position, ballots.optionId);
  const [t] = await db
    .select({ total: count(), voted: sql<number>`count(*) filter (where ${voters.hasVoted})` })
    .from(voters)
    .where(eq(voters.electionId, electionId));

  const votesByOption = new Map<string, number>();
  const abstainByPos = new Map<string, number>();
  for (const r of rows) {
    if (r.optionId) votesByOption.set(r.optionId, (votesByOption.get(r.optionId) ?? 0) + Number(r.n));
    else abstainByPos.set(r.position ?? '', (abstainByPos.get(r.position ?? '') ?? 0) + Number(r.n));
  }

  const election = await getElection(electionId);
  const resolutionRows = await db.select().from(tieResolutions).where(eq(tieResolutions.electionId, electionId));
  const resolutionByPosition = new Map(resolutionRows.map((row) => [row.position, row]));
  const positions = groupOptions(opts).map((g): PositionResult => {
    const abstentions = abstainByPos.get(g.position ?? '') ?? 0;
    const counts = g.options.map((o) => votesByOption.get(o.id) ?? 0);
    const totalBallots = counts.reduce((a, b) => a + b, 0) + abstentions;
    const seats = Math.max(1, election?.positionSeats?.[g.position ?? ''] ?? 1);
    const outcome = positionOutcome(counts, seats);
    return {
      position: g.position,
      seats: outcome.seats,
      noResult: outcome.noResult,
      abstentions,
      totalBallots,
      tie: outcome.tie,
      resolution: resolutionByPosition.has(g.position ?? '') ? (() => { const row = resolutionByPosition.get(g.position ?? '')!; return { status: row.status, method: row.resolutionMethod, winnerOptionIds: row.winnerOptionIds, reason: row.reason, publishedAt: row.publishedAt }; })() : undefined,
      options: g.options.map((o, i) => ({
        optionId: o.id,
        label: o.label,
        imageUrl: o.imageUrl,
        votes: counts[i]!,
        percent: pct(counts[i]!, totalBallots),
        isWinner: outcome.winnerFlags[i] ?? false,
      })),
    };
  });

  const total = Number(t?.total ?? 0);
  const voted = Number(t?.voted ?? 0);
  return { positions, turnout: { voted, total, percent: pct(voted, total) } };
}

export type LoadedResults =
  | { ok: true; election: Election; results: ElectionResults }
  | { ok: false; status: 403 | 404 };

export async function loadResultsForViewer(electionId: string, viewer: Viewer): Promise<LoadedResults> {
  const election = await getElection(electionId);
  if (!election) return { ok: false, status: 404 };
  const [{ now }] = rowsOf<{ now: string }>(await getDb().execute(sql`SELECT now() AS now`)) as [{ now: string }];
  const status = effectiveStatus(election, new Date(now));
  if (resultsAccess({ ...election, status }, viewer) === 'deny') return { ok: false, status: 403 };
  const results = await computeResults(electionId);
  if (viewer === 'public') {
    for (const position of results.positions) {
      if (!position.resolution?.publishedAt) position.resolution = undefined;
    }
  }
  return { ok: true, election: { ...election, status }, results };
}

/** Uses the audit event written by publishElection; never substitutes request or export time. */
export async function loadResultsPublishedAt(electionId: string): Promise<string | null> {
  const [event] = await getDb().select({ createdAt: auditLog.createdAt }).from(auditLog)
    .where(and(eq(auditLog.electionId, electionId), eq(auditLog.action, 'election.publish')))
    .orderBy(desc(auditLog.createdAt)).limit(1);
  return event?.createdAt.toISOString() ?? null;
}

export const sha256Hex = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

function canonicalResults(results: ElectionResults) {
  return {
    turnout: { voted: results.turnout.voted, total: results.turnout.total, percent: results.turnout.percent },
    positions: [...results.positions].sort((a, b) => (a.position ?? '').localeCompare(b.position ?? '')).map((position) => ({
      position: position.position,
      seats: position.seats ?? 1,
      noResult: position.noResult ?? false,
      options: [...position.options].sort((a, b) => a.optionId.localeCompare(b.optionId)).map((option) => ({
        optionId: option.optionId,
        label: option.label,
        imageUrl: option.imageUrl,
        votes: option.votes,
        percent: option.percent,
        isWinner: option.isWinner,
      })),
      abstentions: position.abstentions,
      totalBallots: position.totalBallots,
      tie: position.tie,
      resolution: position.resolution ? {
        status: position.resolution.status,
        method: position.resolution.method,
        winnerOptionIds: [...position.resolution.winnerOptionIds].sort(),
        reason: position.resolution.method === 'runoff' ? null : position.resolution.reason,
        publishedAt: position.resolution.publishedAt?.toISOString() ?? null,
      } : null,
    })),
  };
}

/**
 * V1 remains byte-for-byte compatible for existing result payloads. V2 is used
 * when published runoff data is present and hashes canonical round-separated data.
 */
export function resultsPayloadHash(electionId: string, results: ElectionResults, runoffs: PublishedRunoffPosition[] = []): string {
  if (runoffs.length === 0) return sha256Hex(JSON.stringify({ electionId, results }));
  const publishedRunoffs = [...runoffs].sort((a, b) => a.position.localeCompare(b.position)).map((runoff) => ({
    position: runoff.position,
    publishedAt: runoff.publishedAt,
    winnerOptionIds: [...runoff.winnerOptionIds].sort(),
    fixedWinnerOptionIds: [...runoff.fixedWinnerOptionIds].sort(),
    rounds: [...runoff.rounds].sort((a, b) => a.roundNumber - b.roundNumber).map((round) => ({
      roundNumber: round.roundNumber,
      totalBallots: round.totalBallots,
      abstentions: round.abstentions,
      participation: round.participation,
      eligibleVoters: round.eligibleVoters,
      candidates: [...round.candidates].sort((a, b) => a.optionId.localeCompare(b.optionId)).map((candidate) => ({
        optionId: candidate.optionId,
        label: candidate.label,
        imageUrl: candidate.imageUrl,
        votes: candidate.votes,
        percent: candidate.percent,
      })),
    })),
  }));
  return sha256Hex(JSON.stringify({ version: 2, electionId, results: canonicalResults(results), publishedRunoffs }));
}

export function resultsToCsv(election: Pick<Election, 'title'>, r: ElectionResults, runoffs: PublishedRunoffPosition[] = []): string {
  const rows: (string | number | null)[][] = [['election', 'position', 'round', 'available_seats', 'option', 'votes', 'percent_of_ballots', 'outcome']];
  for (const p of r.positions) {
    const runoff = runoffs.find((item) => item.position === (p.position ?? ''));
    for (const o of p.options) {
      const outcome = p.resolution?.winnerOptionIds.includes(o.optionId)
        ? p.resolution.method === 'runoff'
          ? runoff?.fixedWinnerOptionIds.includes(o.optionId) ? 'winner (round 1)' : 'winner (runoff)'
          : 'winner (approved outcome)'
        : p.resolution?.status === 'vacant' ? 'remaining seat vacant' : p.noResult ? 'no result' : o.isWinner ? 'winner' : p.tie && o.votes === [...p.options].map((x) => x.votes).sort((a, b) => b - a)[Math.min(p.seats ?? 1, p.options.length) - 1] ? 'tie at seat cutoff' : '';
      rows.push([election.title, p.position ?? '', 'Election', p.seats ?? 1, o.label, o.votes, o.percent, outcome]);
    }
    rows.push([election.title, p.position ?? '', 'Election', p.seats ?? 1, '(abstain)', p.abstentions, pct(p.abstentions, p.totalBallots), '']);
  }
  for (const runoff of runoffs) {
    const finalRoundNumber = Math.max(...runoff.rounds.map((round) => round.roundNumber));
    for (const round of runoff.rounds) {
      for (const candidate of round.candidates) {
        const outcome = round.roundNumber === finalRoundNumber && runoff.winnerOptionIds.includes(candidate.optionId) && !runoff.fixedWinnerOptionIds.includes(candidate.optionId) ? 'winner (runoff)' : '';
        rows.push([election.title, runoff.position, `Runoff ${round.roundNumber}`, '', candidate.label, candidate.votes, candidate.percent, outcome]);
      }
      rows.push([election.title, runoff.position, `Runoff ${round.roundNumber}`, '', '(abstain)', round.abstentions, pct(round.abstentions, round.totalBallots), '']);
    }
  }
  rows.push([election.title, '', '', '', 'TURNOUT voted', r.turnout.voted, r.turnout.percent, '']);
  rows.push([election.title, '', '', '', 'TURNOUT eligible', r.turnout.total, '', '']);
  return toCsv(rows);
}
