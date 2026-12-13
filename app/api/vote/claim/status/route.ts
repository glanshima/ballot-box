import { and, eq, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { CLAIM_COOKIE, readClaimSession } from '@/lib/claim-session';
import { cookieFrom } from '@/lib/claim-http';
import { elections, voters } from '@/lib/db/schema';
import { getDb } from '@/lib/db/client';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { MEMBERSHIP_SESSION_COOKIE, validateMembershipSessionToken } from '@/lib/membership/session';
import { unexpectedApiError } from '@/lib/errors/api';
import { errorPayload } from '@/lib/errors/catalogue';

export const dynamic = 'force-dynamic';

/** Checks only whether this authenticated voter has submitted; never returns ballot choices. */
export async function POST(request: Request) {
  const noStore = { 'Cache-Control': 'no-store' };
  try {
    const origin = request.headers.get('origin');
    if (!origin || origin !== new URL(request.url).origin) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
    if (!(await checkLimitProd('claimCastIp', getClientIp(request.headers)))) return NextResponse.json({ error: 'Too many requests. Wait a few minutes, then try again.' }, { status: 429, headers: noStore });
    const claim = readClaimSession(cookieFrom(request, CLAIM_COOKIE));
    if (!claim) return NextResponse.json({ ok: false, code: 'session', error: 'Your session has ended. Verify again before continuing.' }, { status: 401, headers: noStore });
    const [election] = await getDb().select({ sharedVotingEnabled: elections.sharedVotingEnabled, publicTokenVersion: elections.publicTokenVersion,
      status: elections.status, opensAt: elections.opensAt, closesAt: elections.closesAt,
      now: sql<Date>`now()`, voterVerificationMethod: elections.voterVerificationMethod }).from(elections).where(eq(elections.id, claim.electionId)).limit(1);
    if (!election?.sharedVotingEnabled || election.publicTokenVersion !== claim.v) return NextResponse.json({ status: 'unavailable' }, { headers: noStore });
    const [voter] = await getDb().select({ hasVoted: voters.hasVoted, membershipRecordId: voters.membershipRecordId }).from(voters)
      .where(and(eq(voters.id, claim.voterId), eq(voters.electionId, claim.electionId))).limit(1);
    if (!voter) return NextResponse.json({ status: 'unavailable' }, { headers: noStore });
    if (election.voterVerificationMethod !== 'legacy') {
      const membership = await validateMembershipSessionToken(cookieFrom(request, MEMBERSHIP_SESSION_COOKIE), claim.electionId, 'voter');
      if (!membership || !voter.membershipRecordId || membership.membershipRecordId !== voter.membershipRecordId) {
        return NextResponse.json({ ok: false, code: 'session', error: 'Verify your eligibility again before checking this submission.' }, { status: 401, headers: noStore });
      }
    }
    if (voter.hasVoted) return NextResponse.json({ ok: true, status: 'recorded' }, { headers: noStore });
    if (election.status === 'open' && election.now >= election.opensAt && election.now < election.closesAt) {
      return NextResponse.json({ ok: true, status: 'not_recorded', safeToRetry: true }, { headers: noStore });
    }
    const code = election.status === 'draft' || election.now < election.opensAt ? 'VOT_NOT_OPEN' : 'VOT_CLOSED';
    return NextResponse.json({ status: 'unavailable', ...errorPayload(code) }, { headers: noStore });
  } catch (error) {
    return NextResponse.json(unexpectedApiError('vote.claim.status', error), { status: 500, headers: noStore });
  }
}
