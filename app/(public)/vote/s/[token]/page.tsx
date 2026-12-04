import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { GeofenceGate } from '@/components/GeofenceGate';
import { CLAIM_COOKIE, validateClaimSession } from '@/lib/claim-session';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { groupOptions, lookupByRef } from '@/lib/voting';
import { presenceState, PRESENCE_COOKIE, resolveSharedElection, resolveSharedElectionPage } from '@/lib/vote-claim';
import { BallotForm } from '../../[token]/BallotForm';
import { ClaimFlow } from './ClaimFlow';
import { MembershipVerification } from '@/components/MembershipVerification';
import { MEMBERSHIP_SESSION_COOKIE, validateMembershipSessionToken } from '@/lib/membership/session';
import { eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { voters } from '@/lib/db/schema';

export const dynamic = 'force-dynamic'; // never cached: the URL is a capability
export const metadata: Metadata = { title: 'Vote', robots: { index: false, follow: false } };

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <div className="card text-center" role="alert">
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="mt-2 text-slate-700">{body}</p>
      </div>
    </main>
  );
}

export default async function SharedVotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!(await checkLimitProd('tokenPage', getClientIp(await headers())))) return <Notice title="Please wait" body="Too many requests. Try again in a minute." />;

  const publicState = await resolveSharedElectionPage(token);
  if (!publicState) return <Notice title="Link not available" body="This voting link is not available. Check you copied the whole link, or ask your election officer." />;
  const election = publicState.election;
  if (publicState.phase === 'closed') return <Notice title="Voting has ended" body={`The voting window for ${election.title} has closed. Contact your election officer if you need assistance.`} />;
  if (publicState.phase === 'waiting') return <Notice title="Voting has not opened yet" body={`This link is for ${election.title}. Voting will be available from ${election.opensAt.toLocaleString()}. Please return then, or contact your election officer if you need help.`} />;
  if (publicState.phase === 'setup') {
    return <ClaimFlow token={token} title={election.title} venueNotice={false} setupBeforeOpen />;
  }
  // During the voting window, independently require the active window resolver before rendering ballot data.
  const activeElection = await resolveSharedElection(token);
  if (!activeElection) return <Notice title="Voting is not available" body="The voting window is not open right now. Please contact your election officer if you need help." />;

  const jar = await cookies();
  const session = await validateClaimSession(jar.get(CLAIM_COOKIE)?.value);
  if (election.voterVerificationMethod !== 'legacy' && !session) {
    return <main className="mx-auto max-w-md px-4 py-10"><h1 className="text-xl font-bold">Verify your eligibility</h1><p className="mt-1 text-slate-700">{election.title}</p><MembershipVerification electionId={election.id} participant="voter" method={election.voterVerificationMethod} phoneCheck={election.membershipPhoneCheck} numberFormat={election.membershipNumberFormat} maxLength={election.membershipNumberMaxLength} /></main>;
  }
  if (session && session.electionId === election.id) {
    if (election.voterVerificationMethod !== 'legacy') {
      const memberSession = await validateMembershipSessionToken(jar.get(MEMBERSHIP_SESSION_COOKIE)?.value, election.id, 'voter');
      const [voter] = await getDb().select({ membershipRecordId: voters.membershipRecordId }).from(voters).where(eq(voters.id, session.voterId)).limit(1);
      if (!memberSession || !voter?.membershipRecordId || memberSession.membershipRecordId !== voter.membershipRecordId) {
        return <main className="mx-auto max-w-md px-4 py-10"><h1 className="text-xl font-bold">Verify your eligibility</h1><p className="mt-1 text-slate-700">{election.title}</p><MembershipVerification electionId={election.id} participant="voter" method={election.voterVerificationMethod} phoneCheck={election.membershipPhoneCheck} numberFormat={election.membershipNumberFormat} maxLength={election.membershipNumberMaxLength} /></main>;
      }
    }
    const gate = await presenceState(election, jar.get(PRESENCE_COOKIE)?.value, session.voterId);
    if (gate === 'geo') return <GeofenceGate electionId={election.id} venueName={election.venueName} />;
    if (gate === 'scan') return <Notice title="Scan the venue code" body="Scan the code currently shown on the screen, then continue." />;
    const state = await lookupByRef({ voterId: session.voterId });
    if (state.status === 'ok') {
      const groups = groupOptions(state.options).map((g) => ({
        position: g.position,
        options: g.options.map((o) => ({ id: o.id, label: o.label, description: o.description, imageUrl: o.imageUrl })),
      }));
      return <BallotForm claim title={state.election.title} description={state.election.description} groups={groups} />;
    }
    if (state.status === 'voted') return <Notice title="Already voted" body="Your vote has been recorded. Thank you." />;
  }

  const gate = await presenceState(election, jar.get(PRESENCE_COOKIE)?.value);
  if (gate === 'geo') return <GeofenceGate electionId={election.id} venueName={election.venueName} />;
  return <ClaimFlow token={token} title={election.title} venueNotice={gate === 'scan'} pinMode={election.pinSetupBeforeOpen} />;
}
