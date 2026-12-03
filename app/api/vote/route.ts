import { NextResponse } from 'next/server';
import { checkLimit, getClientIp } from '@/lib/ratelimit';
import { hashToken } from '@/lib/tokens';
import { castVote, lookupVoter, type CastResult } from '@/lib/voting';
import { cookieFrom } from '@/lib/claim-http';
import { getElection } from '@/lib/db/queries';
import { consumeOverride, presenceOk, PRESENCE_COOKIE } from '@/lib/vote-claim';
import { voteSchema } from '@/lib/validators';
import { voters } from '@/lib/db/schema';
import { getDb } from '@/lib/db/client';
import { eq } from 'drizzle-orm';
import { MEMBERSHIP_SESSION_COOKIE, validateMembershipSessionToken } from '@/lib/membership/session';

export const dynamic = 'force-dynamic';

const STATUS: Record<Extract<CastResult, { ok: false }>['code'], number> = {
  invalid: 404,
  expired: 410,
  not_open: 403,
  closed: 403,
  voted: 409,
  invalid_choice: 400,
};

export async function POST(request: Request) {
  const noStore = { 'Cache-Control': 'no-store' };
  try {
    // Same-origin only (the voter page is the only legitimate caller).
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
    }

    const ip = getClientIp(request.headers);
    if (!(await checkLimit('vote', ip))) {
      return NextResponse.json({ error: 'Too many requests. Please wait a moment.' }, { status: 429, headers: noStore });
    }

    const parsed = voteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400, headers: noStore });

    if (!(await checkLimit('voteToken', hashToken(parsed.data.token)))) {
      return NextResponse.json({ error: 'Too many requests. Please wait a moment.' }, { status: 429, headers: noStore });
    }

    // Venue-only: both voting paths need presence (rotating-QR cookie) or a live manager override.
    const state = await lookupVoter(parsed.data.token);
    let usedOverride: { electionId: string; voterId: string } | null = null;
    if (state.status === 'ok') {
      const election = await getElection(state.election.id);
      if (election && election.voterVerificationMethod !== 'legacy') {
        const memberSession = await validateMembershipSessionToken(cookieFrom(request, MEMBERSHIP_SESSION_COOKIE), election.id, 'voter');
        const [voter] = await getDb().select({ membershipRecordId: voters.membershipRecordId }).from(voters).where(eq(voters.id, state.voterId)).limit(1);
        if (!memberSession || !voter?.membershipRecordId || memberSession.membershipRecordId !== voter.membershipRecordId) {
          return NextResponse.json({ ok: false, code: 'session' }, { status: 401, headers: noStore });
        }
      }
      if (election?.votingLocation === 'venue_only') {
        const cookie = cookieFrom(request, PRESENCE_COOKIE);
        if (!(await presenceOk(election, cookie))) {
          if (!(await presenceOk(election, cookie, state.voterId))) {
            return NextResponse.json({ ok: false, code: 'presence_required' }, { status: 403, headers: noStore });
          }
          usedOverride = { electionId: election.id, voterId: state.voterId };
        }
      }
    }

    const result = await castVote(parsed.data.token, parsed.data.choices);
    if (result.ok && usedOverride) await consumeOverride(usedOverride.electionId, usedOverride.voterId);
    if (result.ok) return NextResponse.json({ ok: true }, { headers: noStore });
    return NextResponse.json({ ok: false, code: result.code }, { status: STATUS[result.code], headers: noStore });
  } catch {
    // Never log the request body: it contains the token and the ballot.
    console.error('[vote] unexpected error');
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500, headers: noStore });
  }
}
