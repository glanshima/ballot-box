import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { checkLimit, getClientIp } from '@/lib/ratelimit';
import { groupOptions, lookupVoter } from '@/lib/voting';
import { cookies } from 'next/headers';
import { GeofenceGate } from '@/components/GeofenceGate';
import { getElection } from '@/lib/db/queries';
import { voters } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { MembershipVerification } from '@/components/MembershipVerification';
import { readMembershipSession } from '@/lib/membership/session';
import { presenceState, PRESENCE_COOKIE } from '@/lib/vote-claim';
import { BallotForm } from './BallotForm';
import { VoterHeader, type VoterBranding } from '@/components/VoterHeader';
import { ElectionVotingWindow } from '@/components/ElectionVotingWindow';

export const dynamic = 'force-dynamic'; // never cached: the URL contains a secret
export const metadata: Metadata = { title: 'Vote', robots: { index: false, follow: false } };

// Messages are deliberately generic: they never reveal whether an email address is on a voter list.
const MESSAGES = {
  invalid: ['Link not valid', 'This voting link is not valid. Please check you copied the whole link from your email.'],
  expired: ['Link expired', 'This voting link has expired. Contact your election organiser if you think this is a mistake.'],
  not_open: ['Voting has not opened yet', 'Please come back when voting opens.'],
  closed: ['Voting has closed', 'This election is no longer accepting votes.'],
  voted: ['Already voted', 'A vote has already been recorded with this link. Each link can be used once.'],
  scan: ['Scan the venue code', 'This election is voting at the venue only. Scan the code currently shown on the screen, then open your voting link again.'],
  limited: ['Please wait', 'Too many requests. Try again in a minute.'],
} as const;

function Notice({ kind, branding, electionTitle, schedule }: { kind: keyof typeof MESSAGES; branding?: VoterBranding; electionTitle?: string; schedule?: { opensAt: Date; closesAt: Date; status: 'draft' | 'open' | 'closed' | 'published' } }) {
  const [title, body] = MESSAGES[kind];
  return (
    <main className="mx-auto max-w-md space-y-3 px-4 py-16">
      {branding && electionTitle && <VoterHeader title={electionTitle} {...branding} />}
      {schedule && <ElectionVotingWindow opensAt={schedule.opensAt.toISOString()} closesAt={schedule.closesAt.toISOString()} status={schedule.status} />}
      <div className="card text-center" role="alert">
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="mt-2 text-slate-700">{body}</p>
      </div>
    </main>
  );
}

export default async function VotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = getClientIp(await headers());
  if (!(await checkLimit('tokenPage', ip))) return <Notice kind="limited" />;

  const state = await lookupVoter(token);
  if (state.status === 'not_open') {
    const e = state.election;
    const branding: VoterBranding = { brandingMode: e.brandingMode, logoLayout: e.brandingLogoLayout, bannerUrl: e.brandingBannerUrl, leftLogoUrl: e.brandingLeftLogoUrl, rightLogoUrl: e.brandingRightLogoUrl, orgName: e.brandingOrgName, orgAddress: e.brandingOrgAddress, orgPhone: e.brandingOrgPhone, orgEmail: e.brandingOrgEmail, orgWebsite: e.brandingOrgWebsite };
    return <main className="mx-auto max-w-md space-y-3 px-4 py-10"><VoterHeader title={e.title} {...branding} /><ElectionVotingWindow opensAt={e.opensAt.toISOString()} closesAt={e.closesAt.toISOString()} status={e.status} /><div className="card text-center"><h1 className="text-xl font-bold">Voting has not opened yet</h1><p className="mt-2 text-slate-700">Come back to your link when voting opens.</p></div></main>;
  }
  if (state.status !== 'ok') return <Notice kind={state.status} schedule={state.status === 'invalid' ? undefined : state.election} electionTitle={state.status === 'invalid' ? undefined : state.election.title} />;

  const election = await getElection(state.election.id);
  if (election && election.voterVerificationMethod !== 'legacy') {
    const session = await readMembershipSession(election.id, 'voter');
    const [voter] = await getDb().select({ membershipRecordId: voters.membershipRecordId }).from(voters).where(eq(voters.id, state.voterId)).limit(1);
    if (!session || !voter?.membershipRecordId || session.membershipRecordId !== voter.membershipRecordId) {
      const branding: VoterBranding = { brandingMode: election.brandingMode, logoLayout: election.brandingLogoLayout, bannerUrl: election.brandingBannerUrl, leftLogoUrl: election.brandingLeftLogoUrl, rightLogoUrl: election.brandingRightLogoUrl, orgName: election.brandingOrgName, orgAddress: election.brandingOrgAddress, orgPhone: election.brandingOrgPhone, orgEmail: election.brandingOrgEmail, orgWebsite: election.brandingOrgWebsite };
      return <main className="mx-auto max-w-md space-y-3 px-4 py-10"><VoterHeader title={state.election.title} {...branding} /><ElectionVotingWindow opensAt={state.election.opensAt.toISOString()} closesAt={state.election.closesAt.toISOString()} status={election.status} /><h1 className="text-xl font-bold">Verify your eligibility</h1><MembershipVerification electionId={state.election.id} participant="voter" method={election.voterVerificationMethod} phoneCheck={election.membershipPhoneCheck} numberFormat={election.membershipNumberFormat} maxLength={election.membershipNumberMaxLength} sharedMembershipIdsEnabled={election.sharedMembershipIdsEnabled} /></main>;
    }
  }
  if (election?.votingLocation === 'venue_only') {
    const gate = await presenceState(election, (await cookies()).get(PRESENCE_COOKIE)?.value, state.voterId);
    const branding: VoterBranding = { brandingMode: election.brandingMode, logoLayout: election.brandingLogoLayout, bannerUrl: election.brandingBannerUrl, leftLogoUrl: election.brandingLeftLogoUrl, rightLogoUrl: election.brandingRightLogoUrl, orgName: election.brandingOrgName, orgAddress: election.brandingOrgAddress, orgPhone: election.brandingOrgPhone, orgEmail: election.brandingOrgEmail, orgWebsite: election.brandingOrgWebsite };
    if (gate === 'scan') return <Notice kind="scan" branding={branding} electionTitle={state.election.title} />;
    if (gate === 'geo') return <main className="mx-auto max-w-md space-y-3 px-4 py-10"><VoterHeader title={state.election.title} {...branding} /><ElectionVotingWindow opensAt={state.election.opensAt.toISOString()} closesAt={state.election.closesAt.toISOString()} status={election.status} /><GeofenceGate electionId={election.id} venueName={election.venueName} /></main>;
  }

  const groups = groupOptions(state.options, state.election.positionSeats).map((g) => ({
    position: g.position,
    seats: g.seats,
    options: g.options.map((o) => ({ id: o.id, label: o.label, description: o.description, imageUrl: o.imageUrl })),
  }));
  const branding: VoterBranding | undefined = election ? { brandingMode: election.brandingMode, logoLayout: election.brandingLogoLayout, bannerUrl: election.brandingBannerUrl, leftLogoUrl: election.brandingLeftLogoUrl, rightLogoUrl: election.brandingRightLogoUrl, orgName: election.brandingOrgName, orgAddress: election.brandingOrgAddress, orgPhone: election.brandingOrgPhone, orgEmail: election.brandingOrgEmail, orgWebsite: election.brandingOrgWebsite } : undefined;
  return <BallotForm token={token} title={state.election.title} description={state.election.description} groups={groups} branding={branding} opensAt={state.election.opensAt.toISOString()} closesAt={state.election.closesAt.toISOString()} />;
}
