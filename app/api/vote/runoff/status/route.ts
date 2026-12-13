import { eq, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { elections, runoffParticipants, runoffRounds, tieResolutions, voters } from '@/lib/db/schema';
import { cookieFrom, originOk } from '@/lib/claim-http';
import { MEMBERSHIP_SESSION_COOKIE, validateMembershipSessionToken } from '@/lib/membership/session';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { hashToken, TOKEN_REGEX } from '@/lib/tokens';
import { unexpectedApiError } from '@/lib/errors/api';
import { errorPayload } from '@/lib/errors/catalogue';

export const dynamic = 'force-dynamic';
const schema = z.object({ token: z.string().regex(TOKEN_REGEX) }).strict();

/** Participation-only recovery endpoint. It intentionally never reads ballot rows. */
export async function POST(request: Request) {
  const noStore = { 'Cache-Control': 'no-store' };
  try {
    if (!originOk(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
    if (!(await checkLimitProd('vote', getClientIp(request.headers)))) return NextResponse.json({ error: 'Too many requests. Wait a few minutes, then try again.' }, { status: 429, headers: noStore });
    const body = schema.safeParse(await request.json().catch(() => null));
    if (!body.success) return NextResponse.json({ status: 'unavailable', errorCode: 'RUN_INVALID_LINK' }, { status: 400, headers: noStore });
    const tokenHash = hashToken(body.data.token);
    const [row] = await getDb().select({ voted: runoffParticipants.hasVoted, membershipRecordId: voters.membershipRecordId,
      voterId: runoffParticipants.voterId, electionId: runoffRounds.electionId,
      voterVerificationMethod: elections.voterVerificationMethod, status: runoffRounds.status,
      opensAt: runoffRounds.opensAt, closesAt: runoffRounds.closesAt, now: sql<Date>`now()` })
      .from(runoffParticipants).innerJoin(runoffRounds, eq(runoffRounds.id, runoffParticipants.runoffRoundId))
      .innerJoin(tieResolutions, eq(tieResolutions.id, runoffRounds.tieResolutionId))
      .innerJoin(elections, eq(elections.id, runoffRounds.electionId))
      .innerJoin(voters, eq(voters.id, runoffParticipants.voterId))
      .where(eq(runoffParticipants.tokenHash, tokenHash)).limit(1);
    if (!row) return NextResponse.json({ status: 'unavailable', errorCode: 'RUN_INVALID_LINK' }, { status: 404, headers: noStore });
    if (row.voterVerificationMethod !== 'legacy') {
      const membership = await validateMembershipSessionToken(cookieFrom(request, MEMBERSHIP_SESSION_COOKIE), row.electionId, 'voter');
      if (!membership || !row.membershipRecordId || membership.membershipRecordId !== row.membershipRecordId) {
        return NextResponse.json({ ok: false, code: 'session', error: 'Verify your eligibility again before checking this submission.' }, { status: 401, headers: noStore });
      }
    }
    if (row.voted) return NextResponse.json({ ok: true, status: 'recorded' }, { headers: noStore });
    if (['scheduled', 'open'].includes(row.status) && row.now >= row.opensAt && row.now < row.closesAt) {
      return NextResponse.json({ ok: true, status: 'not_recorded', safeToRetry: true }, { headers: noStore });
    }
    const errorCode = row.status === 'scheduled' && row.now < row.opensAt ? 'RUN_NOT_OPEN' : 'RUN_CLOSED';
    return NextResponse.json({ status: 'unavailable', ...errorPayload(errorCode) }, { headers: noStore });
  } catch (error) {
    return NextResponse.json(unexpectedApiError('vote.runoff.status', error), { status: 500, headers: noStore });
  }
}
