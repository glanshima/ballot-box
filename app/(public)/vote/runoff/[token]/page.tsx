import { and, eq, sql } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { MembershipVerification } from '@/components/MembershipVerification';
import { VoterHeader } from '@/components/VoterHeader';
import { GeofenceGate } from '@/components/GeofenceGate';
import { getDb, rowsOf } from '@/lib/db/client';
import { elections, options, runoffParticipants, runoffRounds, tieResolutions, voters } from '@/lib/db/schema';
import { hashToken, TOKEN_REGEX } from '@/lib/tokens';
import { readMembershipSession } from '@/lib/membership/session';
import { PRESENCE_COOKIE, presenceState } from '@/lib/vote-claim';
import { RunoffBallot } from './RunoffBallot';
import { checkLimit, getClientIp } from '@/lib/ratelimit';
import { ElectionVotingWindow } from '@/components/ElectionVotingWindow';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Runoff vote', robots: { index: false, follow: false } };

export default async function RunoffVotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_REGEX.test(token)) notFound();
  if (!(await checkLimit('tokenPage', getClientIp(await headers())))) notFound();
  const db = getDb();
  const [row] = await db.select({ participant: runoffParticipants, round: runoffRounds, tie: tieResolutions, election: elections, voter: voters })
    .from(runoffParticipants).innerJoin(runoffRounds, eq(runoffRounds.id, runoffParticipants.runoffRoundId))
    .innerJoin(tieResolutions, eq(tieResolutions.id, runoffRounds.tieResolutionId))
    .innerJoin(elections, eq(elections.id, runoffRounds.electionId)).innerJoin(voters, eq(voters.id, runoffParticipants.voterId))
    .where(eq(runoffParticipants.tokenHash, hashToken(token))).limit(1);
  if (!row) notFound();
  const dbNow = rowsOf<{ now: string }>(await db.execute(sql`SELECT now() AS now`))[0]?.now;
  if (!dbNow) notFound();
  const now = new Date(dbNow);
  const closed = row.round.status === 'closed' || row.round.status === 'cancelled' || now >= row.round.closesAt;
  const notOpen = row.round.status === 'scheduled' && now < row.round.opensAt;
  const branding = { brandingMode: row.election.brandingMode, logoLayout: row.election.brandingLogoLayout, bannerUrl: row.election.brandingBannerUrl, leftLogoUrl: row.election.brandingLeftLogoUrl, rightLogoUrl: row.election.brandingRightLogoUrl, orgName: row.election.brandingOrgName, orgAddress: row.election.brandingOrgAddress, orgPhone: row.election.brandingOrgPhone, orgEmail: row.election.brandingOrgEmail, orgWebsite: row.election.brandingOrgWebsite };
  const runoffPositionName = row.tie.position || 'Tied candidates';
  const opensAt = row.round.opensAt.toISOString();
  const closesAt = row.round.closesAt.toISOString();
  const header = <header className="mx-auto max-w-2xl space-y-3 px-4 pt-8"><VoterHeader title={row.election.title} {...branding} /><h1 className="text-xl font-bold">{runoffPositionName} runoff</h1><ElectionVotingWindow opensAt={opensAt} closesAt={closesAt} status={row.round.status === 'closed' || row.round.status === 'cancelled' ? 'closed' : 'scheduled'} label="Runoff voting window" /></header>;
  if (row.participant.hasVoted) return <main className="min-h-dvh bg-slate-50">{header}<section className="card mx-auto mt-6 max-w-2xl text-center">A runoff vote has already been recorded with this link.</section></main>;
  if (closed) return <main className="min-h-dvh bg-slate-50">{header}<section className="card mx-auto mt-6 max-w-2xl text-center">This runoff has closed.</section></main>;
  if (notOpen) return <main className="min-h-dvh bg-slate-50">{header}<section className="card mx-auto mt-6 max-w-2xl text-center">This runoff has not opened yet. Please return when its scheduled voting window begins.</section></main>;
  if (row.election.voterVerificationMethod !== 'legacy') {
    const session = await readMembershipSession(row.election.id, 'voter');
    if (!session || !row.voter.membershipRecordId || session.membershipRecordId !== row.voter.membershipRecordId) return <main className="min-h-dvh bg-slate-50">{header}<section className="card mx-auto mt-6 max-w-2xl"><h2 className="mb-4 text-lg font-semibold">Verify your voter eligibility</h2><MembershipVerification electionId={row.election.id} participant="voter" method={row.election.voterVerificationMethod} phoneCheck={row.election.membershipPhoneCheck} numberFormat={row.election.membershipNumberFormat} maxLength={row.election.membershipNumberMaxLength} sharedMembershipIdsEnabled={row.election.sharedMembershipIdsEnabled} /></section></main>;
  }
  if (row.election.votingLocation === 'venue_only') {
    const cookie = (await cookies()).get(PRESENCE_COOKIE)?.value;
    const gate = await presenceState(row.election, cookie, row.voter.id);
    if (gate === 'scan') return <main className="min-h-dvh bg-slate-50">{header}<section className="card mx-auto mt-6 max-w-2xl text-center">Scan the active venue code to continue.</section></main>;
    if (gate === 'geo') return <main className="min-h-dvh bg-slate-50">{header}<div className="mx-auto mt-6 max-w-2xl"><GeofenceGate electionId={row.election.id} venueName={row.election.venueName} /></div></main>;
  }
  const candidates = await db.select({ id: options.id, label: options.label, imageUrl: options.imageUrl }).from(options)
    .where(and(eq(options.electionId, row.election.id), eq(options.position, row.tie.position)));
  const ballotOptions = candidates.filter((c) => row.tie.tiedOptionIds.includes(c.id));
  if (!ballotOptions.length) notFound();
  const seats = Math.max(1, row.tie.seats - row.tie.fixedWinnerOptionIds.length);
  return <main className="min-h-dvh bg-slate-50"><RunoffBallot token={token} title={row.election.title} position={runoffPositionName} options={ballotOptions} seats={seats} instructions={row.round.instructions} branding={branding} opensAt={opensAt} closesAt={closesAt} /></main>;
}
