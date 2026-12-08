import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getElection } from '@/lib/db/queries';
import { getDb } from '@/lib/db/client';
import { voters } from '@/lib/db/schema';
import { getClientIp, checkLimitProd } from '@/lib/ratelimit';
import { originOk } from '@/lib/claim-http';
import { membershipVerificationCompleteSchema } from '@/lib/validators';
import { configuredMethod, consumeMembershipOtp, eligibleForParticipant, membershipRecordVersion, resolveMembershipIdentity, type MembershipMethod } from '@/lib/membership/verification';
import { makeMembershipSession, membershipCookieHeader, type MembershipParticipant } from '@/lib/membership/session';
import { normalisePhone } from '@/lib/phone';
import { identifierHash } from '@/lib/crypto';
import { makeClaimSession, sessionCookieHeaders } from '@/lib/claim-session';
import { errorPayload } from '@/lib/errors/catalogue';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';
const fail = (status = 401) => NextResponse.json({ ...errorPayload('PIN_VERIFICATION_FAILED'), error: 'That did not work. Check the details and try again.' }, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  try {
  if (!originOk(request)) return fail(403);
  const ip = getClientIp(request.headers);
  if (!(await checkLimitProd('membershipVerifyIp', ip))) return NextResponse.json(errorPayload('SYS_RATE_LIMITED'), { status: 429, headers: { 'Cache-Control': 'no-store' } });
  const parsed = membershipVerificationCompleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  const { electionId, participant, method, credential, code, phone, contact } = parsed.data;
  const election = await getElection(electionId);
  if (!election || configuredMethod(election, participant as MembershipParticipant) !== method) return fail();
  const pinSetup = participant === 'voter' && election.sharedVotingEnabled && election.pinSetupBeforeOpen && election.status === 'draft' && Date.now() < election.opensAt.getTime();
  if ((participant === 'voter' && election.status !== 'open' && !pinSetup) || (participant !== 'voter' && election.status !== 'draft')) return fail();
  const identity = await resolveMembershipIdentity(election, method as MembershipMethod, credential, contact);
  if (!identity) return fail();
  const rateHash = identifierHash(electionId, identity.target);
  if (!(await checkLimitProd('membershipVerifyId', `${electionId}:${rateHash}`))) return NextResponse.json(errorPayload('SYS_RATE_LIMITED'), { status: 429, headers: { 'Cache-Control': 'no-store' } });

  let verified = false;
  if (method === 'membership_number' && election.membershipPhoneCheck === 'match') {
    const supplied = phone ? normalisePhone(phone) : null;
    verified = !!supplied?.ok && supplied.e164 === identity.record.phone;
  } else if (code) {
    verified = await consumeMembershipOtp({ electionId, membershipRecordId: identity.record.id, participant: participant as MembershipParticipant, target: identity.target, code });
  }
  if (!verified || !(await eligibleForParticipant(election, participant as MembershipParticipant, identity.record.id))) return fail();

  if (participant === 'voter') {
    const [voter] = await getDb().select({ id: voters.id }).from(voters)
      .where(and(eq(voters.electionId, electionId), eq(voters.membershipRecordId, identity.record.id))).limit(1);
    if (!voter) return fail();
  }
  const version = await membershipRecordVersion(identity.record.id, electionId);
  if (version == null) return fail();
  const token = makeMembershipSession({ electionId, membershipRecordId: identity.record.id, participant: participant as MembershipParticipant, recordVersion: version });
  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  response.headers.append('Set-Cookie', membershipCookieHeader(token));
  if (participant === 'voter') {
    const [voter] = await getDb().select({ id: voters.id }).from(voters)
      .where(and(eq(voters.electionId, electionId), eq(voters.membershipRecordId, identity.record.id))).limit(1);
    if (voter && election.sharedVotingEnabled && !election.pinSetupBeforeOpen) {
      for (const header of sessionCookieHeaders(makeClaimSession(election.id, voter.id, election.publicTokenVersion))) response.headers.append('Set-Cookie', header);
    }
  }
  return response;
  } catch (error) {
    return NextResponse.json(unexpectedApiError('membership.verify.complete', error), { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
