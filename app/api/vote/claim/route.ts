import { NextResponse } from 'next/server';
import { CLAIM_COOKIE, sessionCookieHeaders, validateClaimSession } from '@/lib/claim-session';
import { cookieFrom, forbidden, json, NO_STORE, originOk, tooMany } from '@/lib/claim-http';
import { getElection } from '@/lib/db/queries';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { claimCastSchema } from '@/lib/validators';
import { castVoteForVoter } from '@/lib/voting';
import { consumeOverride, presenceOk, PRESENCE_COOKIE } from '@/lib/vote-claim';
import { MEMBERSHIP_SESSION_COOKIE, validateMembershipSessionToken } from '@/lib/membership/session';
import { voters } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';

export const dynamic = 'force-dynamic';

const STATUS = { invalid: 404, expired: 410, not_open: 403, closed: 403, voted: 409, invalid_choice: 400 } as const;

export async function POST(request: Request) {
  try {
    if (!originOk(request)) return forbidden();
    if (!(await checkLimitProd('claimCastIp', getClientIp(request.headers)))) return tooMany();

    const session = await validateClaimSession(cookieFrom(request, CLAIM_COOKIE));
    if (!session) return json({ ok: false, code: 'session', error: 'Your session has ended. Please verify again.' }, 401);

    const body = claimCastSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ error: 'Invalid request.' }, 400);

    const election = await getElection(session.electionId);
    if (!election) return json({ error: 'Not found.' }, 404);
    if (election.voterVerificationMethod !== 'legacy') {
      const memberSession = await validateMembershipSessionToken(cookieFrom(request, MEMBERSHIP_SESSION_COOKIE), election.id, 'voter');
      const [voter] = await getDb().select({ membershipRecordId: voters.membershipRecordId }).from(voters).where(eq(voters.id, session.voterId)).limit(1);
      if (!memberSession || !voter?.membershipRecordId || memberSession.membershipRecordId !== voter.membershipRecordId) return json({ ok: false, code: 'session' }, 401);
    }
    const cookie = cookieFrom(request, PRESENCE_COOKIE);
    const viaCookie = await presenceOk(election, cookie);
    if (!viaCookie && !(await presenceOk(election, cookie, session.voterId))) {
      return json({ ok: false, code: 'presence_required', error: 'Scan the code currently on the screen at the venue.' }, 403);
    }

    const result = await castVoteForVoter(session.voterId, body.data.choices);
    if (!result.ok) return json({ ok: false, code: result.code }, STATUS[result.code]);

    if (!viaCookie) await consumeOverride(session.electionId, session.voterId); // single use
    const res = NextResponse.json({ ok: true }, { headers: NO_STORE });
    for (const h of sessionCookieHeaders(null)) res.headers.append('Set-Cookie', h); // clear after success
    return res;
  } catch {
    console.error('[claim/cast] unexpected error'); // never log the body: it holds the ballot
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
