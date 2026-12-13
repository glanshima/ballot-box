import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getElection, isUuid } from '@/lib/db/queries';
import { memberSuggestionsOpen, nominationsOpen } from '@/lib/election-rules';
import { sessionVoter } from '@/lib/nominations/member';
import { readMemberSession } from '@/lib/nominations/session';
import { MemberNominationFlow } from './MemberNominationFlow';
import { NominationForm } from './NominationForm';
import { PollSuggestionFlow } from './PollSuggestionFlow';
import { MembershipVerification } from '@/components/MembershipVerification';
import { HelpTip } from '@/components/HelpTip';
import { readMembershipSession } from '@/lib/membership/session';
import { sessionMember } from '@/lib/nominations/member';
import { eligibilityRules } from '@/lib/db/schema';
import { getDb } from '@/lib/db/client';
import { eq } from 'drizzle-orm';
import { ElectionBrandingHeader } from '@/components/ElectionBrandingHeader';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Nomination form' };

export default async function NominatePage({ params, searchParams }: { params: Promise<{ electionId: string }>; searchParams: Promise<{ candidate?: string }> }) {
  const { electionId } = await params;
  const { candidate } = await searchParams;
  if (!isUuid(electionId)) notFound();
  const e = await getElection(electionId);
  if (!e || !e.nominationsEnabled || e.sharingCategories?.nomination !== true) notFound();

  const poll = e.type === 'poll';
  const memberMode = e.nominationMode === 'member';
  if (poll && !memberMode) notFound(); // poll suggestions only exist for verified members

  const now = new Date();
  const open = poll ? memberSuggestionsOpen(e, now) : nominationsOpen(e, now);
  if (!open) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <div className="card text-center" role="status">
          <ElectionBrandingHeader election={e} />
          <h1 className="text-xl font-bold">{poll ? 'Suggestions closed' : 'Nominations closed'}</h1>
          <p className="mt-2 text-slate-700">
            {e.title} is no longer accepting {poll ? 'suggestions' : 'nominations'}.
          </p>
        </div>
      </main>
    );
  }

  let verifiedEmail: string | null = null;
  let membershipVerified = false;
  let verifiedMemberId: string | null = null;
  if (memberMode) {
    if (e.nominatorVerificationMethod === 'legacy') {
      const session = await readMemberSession(e.id);
      if (session) verifiedEmail = (await sessionVoter(e.id, session.voterId))?.email ?? null;
    } else {
      const session = await readMembershipSession(e.id, 'nominator');
      if (session) {
        const member = await sessionMember(e.id, session.membershipRecordId);
        if (member) { verifiedEmail = member.email; membershipVerified = true; verifiedMemberId = member.id; }
      }
    }
  } else if (e.contestantVerificationMethod !== 'legacy' && candidate !== 'external') {
    const session = await readMembershipSession(e.id, 'contestant');
    if (session) {
      const member = await sessionMember(e.id, session.membershipRecordId);
      if (member) { verifiedEmail = member.email; membershipVerified = true; verifiedMemberId = member.id; }
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <ElectionBrandingHeader election={e} />
      <div className="mt-1 flex items-center justify-center gap-2"><h1 className="text-center text-base font-semibold text-indigo-800">{poll ? 'Suggestion form' : 'Nomination form'}</h1><HelpTip label={poll ? 'Poll suggestion form' : 'Nomination form'}>{poll ? 'Verified members can suggest a poll choice. Organisers review suggestions, and only approved choices appear on the ballot.' : 'Submit the requested contact, position, and candidate details. Organisers review nominations; approved candidates may appear on the ballot. If member verification is required, follow the verification steps first.'}</HelpTip></div>
      {poll ? (
        <p className="mt-2 text-sm text-slate-600">
          Only verified members can suggest items. A suggestion appears on the poll only after the organisers approve it.
        </p>
      ) : (
        memberMode && (
          <p className="mt-2 text-sm text-slate-600">
            Only verified members can nominate. Each nominee needs {e.minNominators}&ndash;{e.maxNominators} verified nominators
            before the organisers ask them for consent.
          </p>
        )
      )}
      {e.nominationInstructions && (
        <p className="mt-4 whitespace-pre-line rounded-lg bg-indigo-50 p-3 text-sm text-indigo-950">{e.nominationInstructions}</p>
      )}
      {poll ? (
        membershipVerified || e.nominatorVerificationMethod === 'legacy' ? <PollSuggestionFlow
          electionId={e.id}
          closesAt={e.nominationsCloseAt ? e.nominationsCloseAt.toISOString() : null}
          initialEmail={verifiedEmail}
          alreadyVerified={membershipVerified}
        /> : <MembershipVerification electionId={e.id} participant="nominator" method={e.nominatorVerificationMethod as 'email' | 'phone' | 'membership_number'} phoneCheck={e.membershipPhoneCheck} numberFormat={e.membershipNumberFormat} maxLength={e.membershipNumberMaxLength} sharedMembershipIdsEnabled={e.sharedMembershipIdsEnabled} />
      ) : memberMode ? (
        membershipVerified || e.nominatorVerificationMethod === 'legacy' ? <MemberNominationFlow
          electionId={e.id}
          positions={e.nominationPositions}
          minNominators={e.minNominators}
          maxNominators={e.maxNominators}
          closesAt={e.nominationsCloseAt ? e.nominationsCloseAt.toISOString() : null}
          contactRequirement={e.nomineeContactRequirement}
          initialEmail={verifiedEmail}
          alreadyVerified={membershipVerified}
        /> : <MembershipVerification electionId={e.id} participant="nominator" method={e.nominatorVerificationMethod as 'email' | 'phone' | 'membership_number'} phoneCheck={e.membershipPhoneCheck} numberFormat={e.membershipNumberFormat} maxLength={e.membershipNumberMaxLength} sharedMembershipIdsEnabled={e.sharedMembershipIdsEnabled} />
      ) : (
        <CandidateNominationContent election={e} candidateChoice={candidate} memberVerified={membershipVerified} memberId={verifiedMemberId} />
      )}
    </main>
  );
}

async function CandidateNominationContent({ election, candidateChoice, memberVerified, memberId }: {
  election: NonNullable<Awaited<ReturnType<typeof getElection>>>; candidateChoice?: string; memberVerified: boolean; memberId: string | null;
}) {
  const criteria = await getDb().select({ label: eligibilityRules.label }).from(eligibilityRules).where(eq(eligibilityRules.electionId, election.id)).orderBy(eligibilityRules.sortOrder);
  const requirements = criteria.map((r) => r.label);
  if (election.contestantEligibility === 'legacy') return <NominationForm electionId={election.id} positions={election.nominationPositions} requireEvidence={election.requirePurchaseEvidence} closesAt={election.nominationsCloseAt?.toISOString() ?? null} contactRequirement={election.nomineeContactRequirement} eligibilityCriteria={requirements} />;

  const memberOnly = election.contestantEligibility === 'members_only';
  if (!memberOnly && !['member', 'external'].includes(candidateChoice ?? '')) return <div className="mt-6 grid gap-4 sm:grid-cols-2">
    <a className="card border-indigo-300 text-left hover:border-indigo-600" href={`/nominate/${election.id}?candidate=member`}><strong>Registered member</strong><p className="hint mt-1">Verify your membership before applying.</p></a>
    <a className="card text-left hover:border-indigo-600" href={`/nominate/${election.id}?candidate=external`}><strong>External candidate</strong><p className="hint mt-1">Apply without a membership number. Your contact will be confirmed through the nominee consent process.</p></a>
  </div>;

  const candidateType = memberOnly || candidateChoice === 'member' ? 'member' : 'external';
  if (candidateType === 'member' && !memberVerified) return <div>
    {!memberOnly && <p className="mt-4 text-sm">Applying as a registered member. <a className="text-indigo-700 underline" href={`/nominate/${election.id}?candidate=external`}>Apply as an external candidate</a>.</p>}
    {memberOnly && <p className="mt-4 text-sm text-slate-700">Enter your member ID number below. We verify it against this election’s register before you continue.</p>}
    <MembershipVerification electionId={election.id} participant="contestant" method={election.contestantVerificationMethod as 'email' | 'phone' | 'membership_number'} phoneCheck={election.membershipPhoneCheck} numberFormat={election.membershipNumberFormat} maxLength={election.membershipNumberMaxLength} sharedMembershipIdsEnabled={election.sharedMembershipIdsEnabled} />
  </div>;
  return <div className="space-y-4">
    {candidateType === 'member' && memberVerified && memberId && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-950" role="status">Membership ID verified. This nomination will be linked to your verified member record.</p>}
    <NominationForm electionId={election.id} positions={election.nominationPositions} requireEvidence={election.requirePurchaseEvidence} closesAt={election.nominationsCloseAt?.toISOString() ?? null} contactRequirement={election.nomineeContactRequirement} candidateType={candidateType} eligibilityCriteria={requirements} />
  </div>;
}
