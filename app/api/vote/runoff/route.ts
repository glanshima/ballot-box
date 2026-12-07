import { eq } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, rowsOf } from '@/lib/db/client';
import { elections, runoffParticipants, runoffRounds, tieResolutions, voters } from '@/lib/db/schema';
import { cookieFrom, forbidden, json, originOk, tooMany } from '@/lib/claim-http';
import { MEMBERSHIP_SESSION_COOKIE, validateMembershipSessionToken } from '@/lib/membership/session';
import { PRESENCE_COOKIE, presenceOk } from '@/lib/vote-claim';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { hashToken, TOKEN_REGEX } from '@/lib/tokens';

export const dynamic = 'force-dynamic';
const bodySchema = z.object({ token: z.string().regex(TOKEN_REGEX), optionIds: z.array(z.string().uuid()).max(100), abstain: z.boolean().default(false) }).strict();

export async function POST(request: Request) {
  try {
    if (!originOk(request)) return forbidden();
    if (!(await checkLimitProd('vote', getClientIp(request.headers)))) return tooMany();
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success || new Set(body.data.optionIds).size !== body.data.optionIds.length) return json({ error: 'Invalid ballot.' }, 400);
    if ((!body.data.optionIds.length && !body.data.abstain) || (body.data.optionIds.length > 0 && body.data.abstain)) {
      return json({ error: 'Choose a candidate or explicitly select abstain.' }, 400);
    }
    const db = getDb();
    const [row] = await db.select({ round: runoffRounds, tie: tieResolutions, election: elections, voterId: voters.id, membershipRecordId: voters.membershipRecordId, voted: runoffParticipants.hasVoted })
      .from(runoffParticipants).innerJoin(runoffRounds, eq(runoffRounds.id, runoffParticipants.runoffRoundId))
      .innerJoin(tieResolutions, eq(tieResolutions.id, runoffRounds.tieResolutionId))
      .innerJoin(elections, eq(elections.id, runoffRounds.electionId)).innerJoin(voters, eq(voters.id, runoffParticipants.voterId))
      .where(eq(runoffParticipants.tokenHash, hashToken(body.data.token))).limit(1);
    if (!row) return json({ error: 'This runoff link is unavailable.' }, 404);
    if (row.voted) return json({ error: 'A ballot has already been recorded for this runoff.' }, 409);
    if (row.election.voterVerificationMethod !== 'legacy') {
      const session = await validateMembershipSessionToken(cookieFrom(request, MEMBERSHIP_SESSION_COOKIE), row.election.id, 'voter');
      if (!session || !row.membershipRecordId || session.membershipRecordId !== row.membershipRecordId) return json({ error: 'Verify your voter eligibility before voting.' }, 401);
    }
    if (row.election.votingLocation === 'venue_only' && !(await presenceOk(row.election, cookieFrom(request, PRESENCE_COOKIE), row.voterId))) return json({ error: 'Scan the active venue code to continue.' }, 403);
    const chosen = body.data.optionIds;
    if (chosen.some((id) => !row.tie.tiedOptionIds.includes(id))) return json({ error: 'Choose only from the tied contestants.' }, 400);
    const needed = Math.max(1, row.tie.seats - row.tie.fixedWinnerOptionIds.length);
    if (chosen.length > needed) return json({ error: `Choose up to ${needed} contestant(s), or abstain.` }, 400);
    // jsonb_to_recordset below reads the snake_case SQL column name. Keeping
    // the JSON key aligned prevents PostgreSQL from silently treating every
    // selected candidate as NULL (which results pages report as an abstention).
    const payload = JSON.stringify(chosen.length ? chosen.map((optionId) => ({ option_id: optionId })) : [{ option_id: null }]);
    const result = await db.execute(sql`
      WITH eligible AS (
        SELECT p.runoff_round_id, r.election_id, t.position
        FROM runoff_participants p
        JOIN runoff_rounds r ON r.id = p.runoff_round_id
        JOIN tie_resolutions t ON t.id = r.tie_resolution_id
        WHERE p.token_hash = ${hashToken(body.data.token)}
          AND p.has_voted = false
          AND r.status IN ('scheduled','open')
          AND r.opens_at <= now() AND r.closes_at > now()
        FOR UPDATE OF p
      ),
      marked AS (
        UPDATE runoff_participants p SET has_voted = true, voted_at = date_trunc('day', now())
        FROM eligible e WHERE p.runoff_round_id = e.runoff_round_id AND p.token_hash = ${hashToken(body.data.token)} AND p.has_voted = false
        RETURNING p.runoff_round_id
      ),
      choices AS (
        SELECT x.option_id FROM jsonb_to_recordset(${payload}::jsonb) AS x(option_id uuid)
      ),
      inserted AS (
        INSERT INTO ballots (election_id, runoff_round_id, option_id, "position", cast_bucket)
        SELECT r.election_id, m.runoff_round_id, c.option_id, t.position, date_trunc('hour', now())
        FROM marked m JOIN runoff_rounds r ON r.id = m.runoff_round_id JOIN tie_resolutions t ON t.id = r.tie_resolution_id CROSS JOIN choices c
        RETURNING 1
      )
      SELECT (SELECT count(*) FROM marked)::int AS marked, (SELECT count(*) FROM inserted)::int AS inserted
    `);
    const counts = rowsOf<{ marked: number; inserted: number }>(result)[0];
    if (Number(counts?.marked ?? 0) !== 1) return json({ error: 'This round is closed or your link was already used.' }, 409);
    const expectedBallots = chosen.length || 1;
    if (Number(counts?.inserted ?? 0) !== expectedBallots) {
      console.error('[runoff/cast] ballot insert count mismatch', { expected: expectedBallots, inserted: Number(counts?.inserted ?? 0) });
      return json({ error: 'We could not record your choices. Please contact the election manager before trying again.' }, 500);
    }
    return json({ ok: true });
  } catch (error) {
    console.error('[runoff/cast] unexpected failure', error instanceof Error ? error.name : 'unknown');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
