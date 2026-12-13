import { NextResponse } from 'next/server';
import { getElection } from '@/lib/db/queries';
import { identifierHash } from '@/lib/crypto';
import { getClientIp, checkLimitProd } from '@/lib/ratelimit';
import { originOk } from '@/lib/claim-http';
import { membershipVerificationStartSchema } from '@/lib/validators';
import { configuredMethod, resolveMembershipIdentity, startMembershipOtp, type MembershipMethod } from '@/lib/membership/verification';
import { maskPhone, normalizeMembershipNumber } from '@/lib/membership/identity';
import type { MembershipParticipant } from '@/lib/membership/session';
import { cookieFrom } from '@/lib/claim-http';
import { presenceOk, PRESENCE_COOKIE } from '@/lib/vote-claim';
import { errorPayload } from '@/lib/errors/catalogue';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';
const generic = { ...errorPayload('PIN_VERIFICATION_FAILED'), error: 'Those details could not be verified. Check them and try again.' };
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  try {
  if (!originOk(request)) return json({ error: 'Forbidden' }, 403);
  const ip = getClientIp(request.headers);
  if (!(await checkLimitProd('membershipStartIp', ip))) return json(errorPayload('SYS_RATE_LIMITED'), 429);
  const parsed = membershipVerificationStartSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'Invalid request.' }, 400);
  const { electionId, participant, method, credential, contact } = parsed.data;
  const election = await getElection(electionId);
  if (!election || configuredMethod(election, participant as MembershipParticipant) !== method) return json(generic, 400);
  const pinSetup = participant === 'voter' && election.sharedVotingEnabled && election.pinSetupBeforeOpen && election.status === 'draft' && Date.now() < election.opensAt.getTime();
  if ((participant === 'voter' && election.status !== 'open' && !pinSetup) || (participant !== 'voter' && election.status !== 'draft')) return json(generic, 400);
  if (!pinSetup && election.votingLocation === 'venue_only' && participant === 'voter' && !(await presenceOk(election, cookieFrom(request, PRESENCE_COOKIE)))) {
    return json({ error: 'Scan the venue code currently on the screen before verifying.' }, 403);
  }

  let cleaned = credential;
  if (method === 'membership_number') {
    try { cleaned = normalizeMembershipNumber(credential, election.membershipNumberFormat, election.membershipNumberMaxLength); }
    catch { cleaned = credential.trim(); }
  }
  const rateKey = identifierHash(electionId, cleaned);
  if (!(await checkLimitProd('membershipStartId', `${electionId}:${rateKey}`))) return json(errorPayload('SYS_RATE_LIMITED'), 429);
  const identity = await resolveMembershipIdentity(election, method as MembershipMethod, credential, contact);
  if (!identity) return json(generic, 400);
  if (method === 'membership_number' && !identity.record.phone) return json(generic, 400);

  if (method === 'membership_number' && election.membershipPhoneCheck === 'match') {
    return json({ ok: true, mode: 'match', maskedPhone: identity.record.phone ? maskPhone(identity.record.phone) : null });
  }
  const sent = await startMembershipOtp({ election, participant: participant as MembershipParticipant, identity });
  if (!sent.ok) return json({ ok: false, error: 'A verification code could not be sent. Please try again later.' }, 503);
  return json({ ok: true, mode: 'otp', maskedPhone: method === 'membership_number' ? sent.maskedPhone : undefined });
  } catch (error) {
    return json(unexpectedApiError('membership.verify.start', error), 500);
  }
}
