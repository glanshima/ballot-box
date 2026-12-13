import { NextResponse } from 'next/server';
import { CLAIM_COOKIE, sessionCookieHeaders, validateClaimSession } from '@/lib/claim-session';
import { cookieFrom, forbidden, json, NO_STORE, originOk } from '@/lib/claim-http';
import { getElection } from '@/lib/db/queries';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { claimCastSchema } from '@/lib/validators';
import { castVoteForVoter } from '@/lib/voting';
import { consumeOverride, presenceOk, PRESENCE_COOKIE } from '@/lib/vote-claim';
import { MEMBERSHIP_SESSION_COOKIE, validateMembershipSessionToken } from '@/lib/membership/session';
import { voters } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { errorPayload } from '@/lib/errors/catalogue';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';

const STATUS = { invalid: 404, expired: 410, not_open: 403, closed: 403, voted: 409, invalid_choice: 400 } as const;

export async function POST(request: Request) {
  try {
    if (!originOk(request)) return forbidden();
    if (!(await checkLimitProd('claimCastIp', getClientIp(request.headers)))) return json(errorPayload('VOT_RATE_LIMITED'), 429);

    const session = await validateClaimSession(cookieFrom(request, CLAIM_COOKIE));
    if (!session) return json({ ...errorPayload('PIN_VERIFICATION_EXPIRED'), code: 'session' }, 401);

    const body = claimCastSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ error: 'Invalid request.' }, 400);

    const election = await getElection(session.electionId);
    if (!election) return json({ error: 'Not found.' }, 404);
    if (election.voterVerificationMethod !== 'legacy') {
      const memberSession = await validateMembershipSessionToken(cookieFrom(request, MEMBERSHIP_SESSION_COOKIE), election.id, 'voter');
      const [voter] = await getDb().select({ membershipRecordId: voters.membershipRecordId }).from(voters).where(eq(voters.id, session.voterId)).limit(1);
      if (!memberSession || !voter?.membershipRecordId || memberSession.membershipRecordId !== voter.membershipRecordId) return json({ ...errorPayload('VOT_MEMBERSHIP_REQUIRED'), code: 'session' }, 401);
    }
    const cookie = cookieFrom(request, PRESENCE_COOKIE);
    const viaCookie = await presenceOk(election, cookie);
    if (!viaCookie && !(await presenceOk(election, cookie, session.voterId))) {
      return json({ ...errorPayload('VOT_VENUE_REQUIRED'), code: 'presence_required' }, 403);
    }

    const result = await castVoteForVoter(session.voterId, body.data.choices);
    if (!result.ok) return json({ ...errorPayload(({ invalid: 'VOT_INVALID_LINK', expired: 'VOT_LINK_EXPIRED', not_open: 'VOT_NOT_OPEN', closed: 'VOT_CLOSED', voted: 'VOT_ALREADY_RECORDED', invalid_choice: 'VOT_INVALID_SELECTION' } as const)[result.code]), code: result.code }, STATUS[result.code]);

    if (!viaCookie) await consumeOverride(session.electionId, session.voterId); // single use
    const res = NextResponse.json({ ok: true }, { headers: NO_STORE });
    for (const h of sessionCookieHeaders(null)) res.headers.append('Set-Cookie', h); // clear after success
    return res;
  } catch (error) {
    // Never log the body: it holds the ballot.
    return json(unexpectedApiError('vote.claim.submit', error), 500);
  }
}
