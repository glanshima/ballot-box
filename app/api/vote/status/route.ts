import { NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { elections, voters } from '@/lib/db/schema';
import { checkLimit, getClientIp } from '@/lib/ratelimit';
import { hashToken, TOKEN_REGEX } from '@/lib/tokens';
import { unexpectedApiError } from '@/lib/errors/api';
import { errorPayload } from '@/lib/errors/catalogue';

export const dynamic = 'force-dynamic';
const schema = z.object({ token: z.string().regex(TOKEN_REGEX) }).strict();

/** Checks participation only; never returns ballot choices or election details. */
export async function POST(request: Request) {
  const noStore = { 'Cache-Control': 'no-store' };
  try {
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
    if (!(await checkLimit('vote', getClientIp(request.headers)))) return NextResponse.json({ error: 'Too many requests. Wait a few minutes, then try again.' }, { status: 429, headers: noStore });
    const body = schema.safeParse(await request.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: 'This voting link is not valid.', errorCode: 'VOT_INVALID_LINK' }, { status: 400, headers: noStore });
    if (!(await checkLimit('voteToken', hashToken(body.data.token)))) return NextResponse.json({ error: 'Too many requests. Wait a few minutes, then try again.' }, { status: 429, headers: noStore });
    const [row] = await getDb().select({ hasVoted: voters.hasVoted, expiresAt: voters.tokenExpiresAt,
      electionStatus: elections.status, opensAt: elections.opensAt, closesAt: elections.closesAt,
      now: sql<Date>`now()` })
      .from(voters).innerJoin(elections, eq(elections.id, voters.electionId))
      .where(eq(voters.tokenHash, hashToken(body.data.token))).limit(1);
    if (!row) return NextResponse.json({ status: 'unavailable', ...errorPayload('VOT_INVALID_LINK') }, { headers: noStore });
    if (row.hasVoted) return NextResponse.json({ ok: true, status: 'recorded' }, { headers: noStore });
    if (!row.expiresAt || row.expiresAt <= row.now) return NextResponse.json({ status: 'unavailable', ...errorPayload('VOT_LINK_EXPIRED') }, { headers: noStore });
    if (row.electionStatus === 'closed' || row.electionStatus === 'published' || row.now >= row.closesAt) {
      return NextResponse.json({ status: 'unavailable', ...errorPayload('VOT_CLOSED') }, { headers: noStore });
    }
    if (row.electionStatus !== 'open' || row.now < row.opensAt) return NextResponse.json({ status: 'unavailable', ...errorPayload('VOT_NOT_OPEN') }, { headers: noStore });
    return NextResponse.json({ ok: true, status: 'not_recorded', safeToRetry: true }, { headers: noStore });
  } catch (error) {
    return NextResponse.json(unexpectedApiError('vote.status', error), { status: 500, headers: noStore });
  }
}
