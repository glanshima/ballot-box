import { NextResponse } from 'next/server';
import { cookieFrom, forbidden, json, originOk, tooMany } from '@/lib/claim-http';
import { getDb } from '@/lib/db/client';
import { voters } from '@/lib/db/schema';
import { parseIdentifier } from '@/lib/phone';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { pinSetupCheckSchema } from '@/lib/validators';
import { identifierHash } from '@/lib/crypto';
import { presenceOk, PRESENCE_COOKIE, resolveSharedElectionForPinSetup, verifyOtp } from '@/lib/vote-claim';
import { makePinSetupGrant, pinSetupCookieHeader } from '@/lib/pin-setup-session';
import { and, eq } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    if (!originOk(request)) return forbidden();
    if (!(await checkLimitProd('claimVerifyIp', getClientIp(request.headers)))) return tooMany();
    const body = pinSetupCheckSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ error: 'Enter your registered contact and the six-digit code.' }, 400);
    const { token, identifier, otp, intent } = body.data;
    const election = await resolveSharedElectionForPinSetup(token);
    if (!election || election.voterVerificationMethod !== 'legacy' || !election.allowOtp) return json({ error: 'PIN setup is not available.' }, 404);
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
    const [voter] = await getDb().select({ id: voters.id, hasVoted: voters.hasVoted, voterPinHash: voters.voterPinHash })
      .from(voters).where(and(eq(voters.id, verified.voterId), eq(voters.electionId, election.id))).limit(1);
    if (!voter || voter.hasVoted) return json({ error: 'That did not work. Check your details and try again.' }, 401);

    if (voter.voterPinHash && intent === 'setup') return json({ ok: true, alreadySet: true });
    const mode = voter.voterPinHash && intent === 'change' ? 'change' : 'set';
    const response = NextResponse.json({ ok: true, alreadySet: !!voter.voterPinHash }, { headers: { 'Cache-Control': 'no-store' } });
    response.headers.append('Set-Cookie', pinSetupCookieHeader(makePinSetupGrant(election.id, voter.id, mode)));
    return response;
  } catch {
    console.error('[claim/pin/check] unexpected error');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
