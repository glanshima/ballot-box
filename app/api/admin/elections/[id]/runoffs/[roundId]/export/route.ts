import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { requireElectionAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { decrypt } from '@/lib/crypto';
import { appUrl } from '@/lib/env';
import { toCsv } from '@/lib/csv';
import { logAudit } from '@/lib/audit';
import { runoffParticipants, runoffRounds, voters } from '@/lib/db/schema';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; roundId: string }> }) {
  try {
    const { id, roundId } = await params;
    const { user } = await requireElectionAction(id);
    const [round] = await getDb().select({ id: runoffRounds.id, electionId: runoffRounds.electionId, number: runoffRounds.roundNumber, status: runoffRounds.status }).from(runoffRounds)
      .where(and(eq(runoffRounds.id, roundId), eq(runoffRounds.electionId, id))).limit(1);
    if (!round) return new Response('Not found', { status: 404 });
    if (round.status === 'cancelled') return new Response('Not found', { status: 404 });
    const rows = await getDb().select({ tokenEnc: runoffParticipants.tokenEnc, name: voters.name, email: voters.email, phone: voters.phone }).from(runoffParticipants)
      .innerJoin(voters, eq(voters.id, runoffParticipants.voterId)).where(and(eq(runoffParticipants.runoffRoundId, round.id), eq(runoffParticipants.hasVoted, false)));
    const csv = toCsv([['name', 'email', 'phone', 'runoff_link'], ...rows.map((row) => [row.name, row.email, row.phone, `${appUrl()}/vote/runoff/${decrypt(row.tokenEnc)}`])]);
    await logAudit({ actor: user.email, action: 'tie.runoff.links_export', electionId: id, meta: { runoffRoundId: round.id, linkCount: rows.length } });
    return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="runoff-round-${round.number}-links.csv"`, 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('Forbidden', { status: 403 });
  }
}
