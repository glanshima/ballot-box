import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { requireElectionAction } from '@/lib/authz';
import { logAudit } from '@/lib/audit';
import { toCsv } from '@/lib/csv';
import { getDb } from '@/lib/db/client';
import { computeRunoffResult } from '@/lib/runoff-results';
import { runoffRounds } from '@/lib/db/schema';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; roundId: string }> }) {
  try {
    const { id, roundId } = await params;
    const { user } = await requireElectionAction(id);
    const [round] = await getDb().select({ id: runoffRounds.id, electionId: runoffRounds.electionId, roundNumber: runoffRounds.roundNumber })
      .from(runoffRounds).where(and(eq(runoffRounds.id, roundId), eq(runoffRounds.electionId, id))).limit(1);
    if (!round) return new Response('Not found', { status: 404 });
    const result = await computeRunoffResult(round.id);
    if (!result) return new Response('Not found', { status: 404 });
    const outcome = result.noResult ? 'no result' : result.tied ? 'tie' : 'provisional winner';
    const csv = toCsv([
      ['election_id', 'position', 'runoff_round', 'eligibility', 'eligible_voters', 'voters_participated', 'contestant', 'votes', 'outcome'],
      ...result.options.map((option) => [id, result.tie.position, round.roundNumber, result.round.eligibility, result.round.eligibleVoterCount, result.participation, option.label, option.votes, outcome]),
      [id, result.tie.position, round.roundNumber, result.round.eligibility, result.round.eligibleVoterCount, result.participation, '(abstain)', result.abstentions, outcome],
    ]);
    await logAudit({ actor: user.email, action: 'tie.runoff.results_export', electionId: id, meta: { runoffRoundId: round.id, roundNumber: round.roundNumber } });
    return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="runoff-round-${round.roundNumber}-results.csv"`, 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('Forbidden', { status: 403 });
  }
}
