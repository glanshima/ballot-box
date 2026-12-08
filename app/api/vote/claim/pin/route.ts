import { and, eq, isNull } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { cookieFrom, forbidden, json, originOk, tooMany } from '@/lib/claim-http';
import { hashVoterPin, identifierHash, isVoterPinValid } from '@/lib/crypto';
import { getDb } from '@/lib/db/client';
import { voters } from '@/lib/db/schema';
import { parseIdentifier } from '@/lib/phone';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { voterPinSetupSchema } from '@/lib/validators';
import { presenceOk, PRESENCE_COOKIE, resolveSharedElectionForPinSetup, verifyOtp } from '@/lib/vote-claim';
import { validateMembershipSessionToken, MEMBERSHIP_SESSION_COOKIE } from '@/lib/membership/session';
import { membershipVoterPinSetupSchema } from '@/lib/validators';
import { pinSetupGrantSchema } from '@/lib/validators';
import { PIN_SETUP_COOKIE, pinSetupCookieHeader, readPinSetupGrant } from '@/lib/pin-setup-session';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    if (!originOk(request)) return forbidden();
    const ip = getClientIp(request.headers);
    if (!(await checkLimitProd('claimVerifyIp', ip))) return tooMany();
    const raw = await request.json().catch(() => null);
    const grantBody = pinSetupGrantSchema.safeParse(raw);
    if (grantBody.success) {
      const election = await resolveSharedElectionForPinSetup(grantBody.data.token);
      if (!election || election.voterVerificationMethod !== 'legacy') return json({ error: 'PIN setup is not available.' }, 404);
      if (!isVoterPinValid(grantBody.data.pin, { pattern: election.voterPinPattern, length: election.voterPinLength })) return json({ error: `PIN must be ${election.voterPinLength} ${election.voterPinPattern === 'numeric' ? 'digits' : 'letters or numbers'}.` }, 400);
      const grant = readPinSetupGrant(cookieFrom(request, PIN_SETUP_COOKIE), election.id);
      if (!grant) return json({ error: 'Your verification expired. Request a new code and try again.', errorCode: 'PIN_VERIFICATION_EXPIRED' }, 401);
      if (election.status === 'open' && !(await presenceOk(election, cookieFrom(request, PRESENCE_COOKIE), grant.voterId))) {
        return json({ error: 'Scan the code currently on the screen at the venue.', code: 'presence_required' }, 403);
      }
      const pinHash = await hashVoterPin(grantBody.data.pin, { pattern: election.voterPinPattern, length: election.voterPinLength });
      const conditions = [eq(voters.id, grant.voterId), eq(voters.electionId, election.id), eq(voters.hasVoted, false)];
      if (grant.mode === 'set') conditions.push(isNull(voters.voterPinHash));
      const saved = await getDb().update(voters).set({ voterPinHash: pinHash, voterPinSetAt: new Date(), codeFailedAttempts: 0, codeLockedUntil: null })
        .where(and(...conditions)).returning({ id: voters.id });
      if (saved.length === 0) return json({ error: 'That did not work. Check the details and try again.' }, 401);
      const response = NextResponse.json({ ok: true, message: 'Your PIN is set. Keep it private; use this same link when voting opens.' }, { headers: { 'Cache-Control': 'no-store' } });
      response.headers.append('Set-Cookie', pinSetupCookieHeader(null));
      return response;
    }

    const memberBody = membershipVoterPinSetupSchema.safeParse(raw);
    if (memberBody.success) {
      const election = await resolveSharedElectionForPinSetup(memberBody.data.token);
      if (!election || election.voterVerificationMethod === 'legacy') return json({ error: 'PIN setup is not available.' }, 404);
      if (!isVoterPinValid(memberBody.data.pin, { pattern: election.voterPinPattern, length: election.voterPinLength })) return json({ error: `PIN must be ${election.voterPinLength} ${election.voterPinPattern === 'numeric' ? 'digits' : 'letters or numbers'}.` }, 400);
      if (!(await checkLimitProd('claimElection', election.id))) return tooMany();
      const member = await validateMembershipSessionToken(cookieFrom(request, MEMBERSHIP_SESSION_COOKIE), election.id, 'voter');
      if (!member) return json({ error: 'Verify your membership before setting a PIN.' }, 401);
      const [voter] = await getDb().select({ id: voters.id, hasVoted: voters.hasVoted }).from(voters)
        .where(and(eq(voters.electionId, election.id), eq(voters.membershipRecordId, member.membershipRecordId))).limit(1);
      if (!voter || voter.hasVoted) return json({ error: 'That did not work. Check your details and try again.' }, 401);
      if (election.status === 'open' && !(await presenceOk(election, cookieFrom(request, PRESENCE_COOKIE), voter.id))) {
        return json({ error: 'Scan the code currently on the screen at the venue.', code: 'presence_required' }, 403);
      }
      const pinHash = await hashVoterPin(memberBody.data.pin, { pattern: election.voterPinPattern, length: election.voterPinLength });
      const saved = await getDb().update(voters).set({ voterPinHash: pinHash, voterPinSetAt: new Date(), codeFailedAttempts: 0, codeLockedUntil: null })
        .where(and(eq(voters.id, voter.id), eq(voters.electionId, election.id), eq(voters.hasVoted, false))).returning({ id: voters.id });
      if (saved.length === 0) return json({ error: 'That did not work. Check your details and try again.' }, 401);
      return json({ ok: true, message: 'Your PIN is set. Keep it private; use this same link and PIN when voting opens.' });
    }

    const body = voterPinSetupSchema.safeParse(raw);
    if (!body.success) return json({ error: 'Enter the six-digit verification code and a valid 4–8 character PIN.' }, 400);
    const { token, identifier, otp, pin, intent } = body.data;
    const election = await resolveSharedElectionForPinSetup(token);
    if (!election || election.voterVerificationMethod !== 'legacy' || !election.allowOtp) return json({ error: 'PIN setup is not available.' }, 404);
    if (!isVoterPinValid(pin, { pattern: election.voterPinPattern, length: election.voterPinLength })) return json({ error: `PIN must be ${election.voterPinLength} ${election.voterPinPattern === 'numeric' ? 'digits' : 'letters or numbers'}.` }, 400);
    if (!(await checkLimitProd('claimElection', election.id))) return tooMany();
    const id = parseIdentifier(identifier);
    if (!id) return json({ error: 'That did not work. Check your details and try again.' }, 401);
    const ih = identifierHash(election.id, id.value);
    if (!(await checkLimitProd('claimVerifyIdentifier', `${election.id}:${ih}`))) return tooMany();
    const verified = await verifyOtp(election, id, otp);
    if (!verified.ok) return json({ error: 'That did not work. Check your details and try again.' }, 401);
    if (election.status === 'open' && !(await presenceOk(election, cookieFrom(request, PRESENCE_COOKIE), verified.voterId))) {
      return json({ error: 'Scan the code currently on the screen at the venue.', code: 'presence_required' }, 403);
    }
    const [currentVoter] = await getDb().select({ hasVoted: voters.hasVoted, voterPinHash: voters.voterPinHash }).from(voters)
      .where(and(eq(voters.id, verified.voterId), eq(voters.electionId, election.id))).limit(1);
    if (!currentVoter || currentVoter.hasVoted) return json({ error: 'That did not work. Check your details and try again.' }, 401);
    if (currentVoter.voterPinHash && intent === 'setup') {
      return json({ ok: true, alreadySet: true, message: 'Your PIN is already set. Come back to this same link when voting opens.' });
    }
    const pinHash = await hashVoterPin(pin, { pattern: election.voterPinPattern, length: election.voterPinLength });
    const updated = await getDb().update(voters).set({ voterPinHash: pinHash, voterPinSetAt: new Date(), codeFailedAttempts: 0, codeLockedUntil: null })
      .where(and(eq(voters.id, verified.voterId), eq(voters.electionId, election.id), eq(voters.hasVoted, false))).returning({ id: voters.id });
    if (updated.length === 0) return json({ error: 'That did not work. Check your details and try again.' }, 401);
    return json({ ok: true, message: 'Your PIN is set. Keep it private; you will use the same link and PIN when voting opens.' });
  } catch (error) {
    return json(unexpectedApiError('vote.pin.setup', error), 500);
  }
}
