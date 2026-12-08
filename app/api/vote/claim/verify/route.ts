import { NextResponse } from 'next/server';
import { unexpectedApiError } from '@/lib/errors/api';
import { makeClaimSession, sessionCookieHeaders } from '@/lib/claim-session';
import { cookieFrom, forbidden, NO_STORE, json, originOk, tooMany } from '@/lib/claim-http';
import { identifierHash } from '@/lib/crypto';
import { getDb } from '@/lib/db/client';
import { voters } from '@/lib/db/schema';
import { parseIdentifier } from '@/lib/phone';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { claimVerifySchema } from '@/lib/validators';
import { eq } from 'drizzle-orm';
import { findVoter, presenceOk, PRESENCE_COOKIE, resolveSharedElection, verifyAccessCodeFor, verifyOtp, verifyVoterPinFor } from '@/lib/vote-claim';
import { MEMBERSHIP_SESSION_COOKIE, validateMembershipSessionToken } from '@/lib/membership/session';

export const dynamic = 'force-dynamic';

const GENERIC_FAIL = { ok: false, error: 'That did not work. Check the details and try again, or contact your election officer.' };

export async function POST(request: Request) {
  try {
    if (!originOk(request)) return forbidden();
    const ip = getClientIp(request.headers);
    if (!(await checkLimitProd('claimVerifyIp', ip))) return tooMany();

    const body = claimVerifySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ error: 'Invalid request.' }, 400);
    const { token, identifier, method, code } = body.data;

    const election = await resolveSharedElection(token);
    if (!election) return json({ error: 'This link is not available.' }, 404);
    const memberMode = election.voterVerificationMethod !== 'legacy';
    if (memberMode && !election.pinSetupBeforeOpen) return json(GENERIC_FAIL, 401);
    if (election.pinSetupBeforeOpen && method === 'otp') return json(GENERIC_FAIL, 401);
    const id = parseIdentifier(identifier);
    if (!id) return json(GENERIC_FAIL, 401);
    const memberSession = memberMode ? await validateMembershipSessionToken(cookieFrom(request, MEMBERSHIP_SESSION_COOKIE), election.id, 'voter') : null;
    if (memberMode && !memberSession) return json(GENERIC_FAIL, 401);
    const matchedVoter = memberMode ? await findVoter(election.id, id) : null;
    if (memberMode && matchedVoter?.membershipRecordId !== memberSession?.membershipRecordId) return json(GENERIC_FAIL, 401);
    const ih = identifierHash(election.id, id.value);
    if (!(await checkLimitProd('claimVerifyIdentifier', `${election.id}:${ih}`)) || !(await checkLimitProd('claimElection', election.id))) return tooMany();

    const cookie = cookieFrom(request, PRESENCE_COOKIE);
    let present = await presenceOk(election, cookie);
    if (!present) present = await presenceOk(election, cookie, (matchedVoter ?? await findVoter(election.id, id))?.id);
    if (!present) return json({ error: 'Scan the code currently on the screen at the venue.', code: 'presence_required' }, 403);

    if (method === 'otp' && !election.allowOtp) return json(GENERIC_FAIL, 401);
    const res = method === 'otp'
      ? await verifyOtp(election, id, code)
      : election.pinSetupBeforeOpen
        ? await verifyVoterPinFor(election, id, code)
        : await verifyAccessCodeFor(election, id, code);
    if (!res.ok) return json(GENERIC_FAIL, 401);

    // First point where existence may be revealed.
    const [v] = await getDb().select({ hasVoted: voters.hasVoted }).from(voters).where(eq(voters.id, res.voterId)).limit(1);
    if (v?.hasVoted) return json({ ok: true, alreadyVoted: true });

    const res2 = NextResponse.json({ ok: true, alreadyVoted: false }, { headers: NO_STORE });
    for (const h of sessionCookieHeaders(makeClaimSession(election.id, res.voterId, election.publicTokenVersion))) res2.headers.append('Set-Cookie', h);
    return res2;
  } catch (error) {
    return json(unexpectedApiError('vote.claim.verify', error), 500);
  }
}
