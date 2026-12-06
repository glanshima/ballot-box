import { createHash } from 'node:crypto';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import { toCsv } from './csv';
import { getDb, rowsOf } from './db/client';
import { effectiveStatus } from './election-rules';
import { getElection, getOptions } from './db/queries';
import { ballots, tieResolutions, voters, type Election } from './db/schema';
import { groupOptions } from './voting';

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

export const sha256Hex = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** SHA-256 over the results payload printed in exports. Stable field order matters. */
export function resultsPayloadHash(electionId: string, results: ElectionResults): string {
  return sha256Hex(JSON.stringify({ electionId, results }));
}

export function resultsToCsv(election: Pick<Election, 'title'>, r: ElectionResults): string {
  const rows: (string | number | null)[][] = [['election', 'position', 'available_seats', 'option', 'votes', 'percent_of_ballots', 'outcome']];
  for (const p of r.positions) {
    for (const o of p.options) {
      const outcome = p.resolution?.winnerOptionIds.includes(o.optionId) ? 'approved winner' : p.resolution?.status === 'vacant' ? 'remaining seat vacant' : p.noResult ? 'no result' : o.isWinner ? 'winner' : p.tie && o.votes === [...p.options].map((x) => x.votes).sort((a, b) => b - a)[Math.min(p.seats ?? 1, p.options.length) - 1] ? 'tie at seat cutoff' : '';
      rows.push([election.title, p.position ?? '', p.seats ?? 1, o.label, o.votes, o.percent, outcome]);
    }
    rows.push([election.title, p.position ?? '', p.seats ?? 1, '(abstain)', p.abstentions, pct(p.abstentions, p.totalBallots), '']);
  }
  rows.push([election.title, '', '', 'TURNOUT voted', r.turnout.voted, r.turnout.percent, '']);
  rows.push([election.title, '', '', 'TURNOUT eligible', r.turnout.total, '', '']);
  return toCsv(rows);
}
