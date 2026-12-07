import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { GeofenceGate } from '@/components/GeofenceGate';
import { VoterHeader, type VoterBranding } from '@/components/VoterHeader';
import { CLAIM_COOKIE, validateClaimSession } from '@/lib/claim-session';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { groupOptions, lookupByRef } from '@/lib/voting';
import { presenceState, PRESENCE_COOKIE, resolveSharedElection, resolveSharedElectionPage } from '@/lib/vote-claim';
import { BallotForm } from '../../[token]/BallotForm';
import { ClaimFlow } from './ClaimFlow';
import { MembershipVerification } from '@/components/MembershipVerification';
import { MEMBERSHIP_SESSION_COOKIE, validateMembershipSessionToken } from '@/lib/membership/session';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { voters } from '@/lib/db/schema';
import { MemberPinSetup } from './MemberPinSetup';
import { LocalTimeWindow } from '@/components/LocalTimeWindow';
import { ElectionCountdown } from '@/components/ElectionCountdown';

export const dynamic = 'force-dynamic'; // never cached: the URL is a capability
export const metadata: Metadata = { title: 'Vote', robots: { index: false, follow: false } };

function Notice({ title, body, election }: { title: string; body: string; election?: VoterBranding & { title: string } }) {
  return <main className="mx-auto max-w-md px-4 py-10">
    {election && <VoterHeader {...election} />}
    <div className="card text-center" role="alert"><h1 className="text-xl font-bold">{title}</h1><p className="mt-2 text-slate-700">{body}</p></div>
  </main>;
}

export default async function SharedVotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!(await checkLimitProd('tokenPage', getClientIp(await headers())))) return <Notice title="Please wait" body="Too many requests. Try again in a minute." />;

  const publicState = await resolveSharedElectionPage(token);
  if (!publicState) return <Notice title="This link is not working" body="Check you copied all of it, or ask your election officer for a new one." />;
  const election = publicState.election;
  const branding: VoterBranding = {
    brandingMode: election.brandingMode, logoLayout: election.brandingLogoLayout,
    bannerUrl: election.brandingBannerUrl, leftLogoUrl: election.brandingLeftLogoUrl,
    rightLogoUrl: election.brandingRightLogoUrl, orgName: election.brandingOrgName,
    orgAddress: election.brandingOrgAddress, orgPhone: election.brandingOrgPhone,
    orgEmail: election.brandingOrgEmail, orgWebsite: election.brandingOrgWebsite,
  };
  const votingWindow = `${election.opensAt.toISOString()} and ${election.closesAt.toISOString()}`;
  if (publicState.phase === 'closed') return <Notice election={{ ...branding, title: election.title }} title="Voting has ended" body={`The voting window for ${election.title} has closed. Contact your election officer if you need assistance.`} />;
  if (publicState.phase === 'waiting') return <main className="mx-auto max-w-md px-4 py-10"><VoterHeader title={election.title} {...branding} /><div className="card text-center"><h1 className="text-xl font-bold">Voting has not opened yet</h1><p className="mt-2 text-slate-700">Come back to this same link when voting opens between <LocalTimeWindow opensAt={election.opensAt.toISOString()} closesAt={election.closesAt.toISOString()} />.</p><ElectionCountdown className="mt-3" opensAt={election.opensAt.toISOString()} closesAt={election.closesAt.toISOString()} status={election.status} /></div></main>;

  const jar = await cookies();
  const session = await validateClaimSession(jar.get(CLAIM_COOKIE)?.value);
  const memberMode = election.voterVerificationMethod !== 'legacy';
  const memberSession = memberMode ? await validateMembershipSessionToken(jar.get(MEMBERSHIP_SESSION_COOKIE)?.value, election.id, 'voter') : null;

  if (publicState.phase === 'setup') {
    if (!memberMode) return <ClaimFlow token={token} title={election.title} branding={branding} venueNotice={false} setupBeforeOpen pinPattern={election.voterPinPattern} pinLength={election.voterPinLength} votingWindow={votingWindow} />;
    if (!memberSession) return <main className="mx-auto max-w-md px-4 py-10"><VoterHeader title={election.title} {...branding} /><h1 className="text-xl font-bold">Set up your voting PIN</h1><p className="mt-2 rounded bg-indigo-50 p-3 text-sm text-indigo-950">Verify your membership and set your private PIN now. Ballot choices stay hidden until voting opens between <LocalTimeWindow opensAt={election.opensAt.toISOString()} closesAt={election.closesAt.toISOString()} />.</p><MembershipVerification electionId={election.id} participant="voter" method={election.voterVerificationMethod as 'email' | 'phone' | 'membership_number'} phoneCheck={election.membershipPhoneCheck} numberFormat={election.membershipNumberFormat} maxLength={election.membershipNumberMaxLength} /></main>;
    const [setupVoter] = await getDb().select({ id: voters.id, hasVoted: voters.hasVoted, hasPin: voters.voterPinHash }).from(voters).where(and(eq(voters.electionId, election.id), eq(voters.membershipRecordId, memberSession.membershipRecordId))).limit(1);
    if (!setupVoter || setupVoter.hasVoted) return <Notice election={{ ...branding, title: election.title }} title="Voter record not found" body="Contact your election officer to check your voter registration." />;
    return <main className="mx-auto max-w-md px-4 py-10"><VoterHeader title={election.title} {...branding} /><h1 className="text-xl font-bold">Set up your voting PIN</h1><p className="mt-2 rounded bg-indigo-50 p-3 text-sm text-indigo-950">Your membership is verified. Set your private {election.voterPinLength}-character PIN. The ballot remains hidden until voting opens between <LocalTimeWindow opensAt={election.opensAt.toISOString()} closesAt={election.closesAt.toISOString()} />.</p><MemberPinSetup token={token} beforeOpen alreadySet={!!setupVoter.hasPin} pinPattern={election.voterPinPattern} pinLength={election.voterPinLength} votingWindow={votingWindow} /></main>;
  }

  // The active-window resolver independently gates ballot data.
  const activeElection = await resolveSharedElection(token);
  if (!activeElection) return <Notice election={{ ...branding, title: election.title }} title="Voting is not available" body="The voting window is not open right now. Please contact your election officer if you need help." />;

  if (memberMode && !memberSession) return <main className="mx-auto max-w-md px-4 py-10"><VoterHeader title={election.title} {...branding} /><h1 className="text-xl font-bold">Verify your eligibility</h1><MembershipVerification electionId={election.id} participant="voter" method={election.voterVerificationMethod as 'email' | 'phone' | 'membership_number'} phoneCheck={election.membershipPhoneCheck} numberFormat={election.membershipNumberFormat} maxLength={election.membershipNumberMaxLength} /></main>;

  let memberVoter: { id: string; membershipRecordId: string | null; email: string | null; phone: string | null; voterPinHash: string | null; hasVoted: boolean } | undefined;
  if (memberMode && memberSession) {
    [memberVoter] = await getDb().select({ id: voters.id, membershipRecordId: voters.membershipRecordId, email: voters.email, phone: voters.phone, voterPinHash: voters.voterPinHash, hasVoted: voters.hasVoted })
      .from(voters).where(and(eq(voters.electionId, election.id), eq(voters.membershipRecordId, memberSession.membershipRecordId))).limit(1);
    if (!memberVoter || memberVoter.hasVoted) return <Notice election={{ ...branding, title: election.title }} title="Voter record not found" body="Contact your election officer to check your voter registration." />;
    if (election.pinSetupBeforeOpen && !memberVoter.voterPinHash) return <main className="mx-auto max-w-md px-4 py-10"><VoterHeader title={election.title} {...branding} /><h1 className="text-xl font-bold">Set up your voting PIN</h1><MemberPinSetup token={token} beforeOpen={false} pinPattern={election.voterPinPattern} pinLength={election.voterPinLength} votingWindow={votingWindow} /></main>;
    if (election.pinSetupBeforeOpen && !session) {
      const memberGate = await presenceState(election, jar.get(PRESENCE_COOKIE)?.value, memberVoter.id);
      if (memberGate === 'geo') return <main className="mx-auto max-w-md px-4 py-10"><VoterHeader title={election.title} {...branding} /><GeofenceGate electionId={election.id} venueName={election.venueName} /></main>;
      if (memberGate === 'scan') return <Notice election={{ ...branding, title: election.title }} title="Scan the venue code" body="Scan the code on the venue screen to continue." />;
      return <ClaimFlow token={token} title={election.title} branding={branding} venueNotice={false} pinMode initialIdentifier={memberVoter.email ?? memberVoter.phone ?? ''} memberMode pinPattern={election.voterPinPattern} pinLength={election.voterPinLength} votingWindow={votingWindow} />;
    }
  }

  if (session && session.electionId === election.id) {
    if (memberMode) {
      const [voter] = await getDb().select({ membershipRecordId: voters.membershipRecordId }).from(voters).where(eq(voters.id, session.voterId)).limit(1);
      if (!memberSession || !voter?.membershipRecordId || memberSession.membershipRecordId !== voter.membershipRecordId) return <main className="mx-auto max-w-md px-4 py-10"><VoterHeader title={election.title} {...branding} /><h1 className="text-xl font-bold">Verify your eligibility</h1><MembershipVerification electionId={election.id} participant="voter" method={election.voterVerificationMethod as 'email' | 'phone' | 'membership_number'} phoneCheck={election.membershipPhoneCheck} numberFormat={election.membershipNumberFormat} maxLength={election.membershipNumberMaxLength} /></main>;
    }
    const gate = await presenceState(election, jar.get(PRESENCE_COOKIE)?.value, session.voterId);
    if (gate === 'geo') return <main className="mx-auto max-w-md px-4 py-10"><VoterHeader title={election.title} {...branding} /><GeofenceGate electionId={election.id} venueName={election.venueName} /></main>;
    if (gate === 'scan') return <Notice election={{ ...branding, title: election.title }} title="Scan the venue code" body="Scan the code on the venue screen to continue." />;
    const state = await lookupByRef({ voterId: session.voterId });
    if (state.status === 'ok') {
      const groups = groupOptions(state.options, state.election.positionSeats).map((g) => ({ position: g.position, seats: g.seats, options: g.options.map((o) => ({ id: o.id, label: o.label, description: o.description, imageUrl: o.imageUrl })) }));
      return <BallotForm claim title={state.election.title} description={state.election.description} groups={groups} branding={branding} closesAt={election.closesAt.toISOString()} />;
    }
    if (state.status === 'voted') return <Notice election={{ ...branding, title: election.title }} title="Already voted" body="Your vote has been recorded. Thank you." />;
  }

  const gate = await presenceState(election, jar.get(PRESENCE_COOKIE)?.value);
  if (gate === 'geo') return <main className="mx-auto max-w-md px-4 py-10"><VoterHeader title={election.title} {...branding} /><GeofenceGate electionId={election.id} venueName={election.venueName} /></main>;
  return <ClaimFlow token={token} title={election.title} branding={branding} venueNotice={gate === 'scan'} pinMode={election.pinSetupBeforeOpen} pinPattern={election.voterPinPattern} pinLength={election.voterPinLength} votingWindow={votingWindow} />;
}
