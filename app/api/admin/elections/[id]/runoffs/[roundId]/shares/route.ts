import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { requireElectionAction } from '@/lib/authz';
import { logAudit } from '@/lib/audit';
import { appUrl } from '@/lib/env';
import { decrypt } from '@/lib/crypto';
import { getDb } from '@/lib/db/client';
import { elections, runoffParticipants, runoffRounds, voters } from '@/lib/db/schema';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; roundId: string }> }) {
  try {
    const { id, roundId } = await params;
    const { user } = await requireElectionAction(id);
    const [round] = await getDb().select({ id: runoffRounds.id, number: runoffRounds.roundNumber, status: runoffRounds.status })
      .from(runoffRounds).where(and(eq(runoffRounds.id, roundId), eq(runoffRounds.electionId, id))).limit(1);
    if (!round || round.status === 'cancelled') return NextResponse.json({ error: 'Runoff not found.' }, { status: 404 });
    const [election] = await getDb().select({ title: elections.title, brandingMode: elections.brandingMode, organizationName: elections.brandingOrgName, organizationEmail: elections.brandingOrgEmail, organizationPhone: elections.brandingOrgPhone, organizationAddress: elections.brandingOrgAddress, organizationWebsite: elections.brandingOrgWebsite })
      .from(elections).where(eq(elections.id, id)).limit(1);

    const rows = await getDb().select({ voterId: voters.id, tokenEnc: runoffParticipants.tokenEnc, name: voters.name, email: voters.email, phone: voters.phone, hasVoted: runoffParticipants.hasVoted })
      .from(runoffParticipants).innerJoin(voters, eq(voters.id, runoffParticipants.voterId))
      .where(eq(runoffParticipants.runoffRoundId, round.id));
    const invitations = rows.map(({ tokenEnc, ...voter }) => ({
      ...voter,
      link: voter.hasVoted ? null : `${appUrl()}/vote/runoff/${decrypt(tokenEnc)}`,
    }));
    await logAudit({ actor: user.email, action: 'tie.runoff.links_shared', electionId: id, meta: { runoffRoundId: round.id, linkCount: invitations.filter((invite) => invite.link).length } });
    return NextResponse.json({ roundNumber: round.number, election, invitations }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
}
