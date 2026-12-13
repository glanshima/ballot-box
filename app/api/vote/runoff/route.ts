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
import { serializeRunoffChoices } from '@/lib/runoff-ballot';
import { errorPayload } from '@/lib/errors/catalogue';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';
const bodySchema = z.object({ token: z.string().regex(TOKEN_REGEX), optionIds: z.array(z.string().uuid()).max(100), abstain: z.boolean().default(false) }).strict();

export async function POST(request: Request) {
  try {
    if (!originOk(request)) return forbidden();
    if (!(await checkLimitProd('vote', getClientIp(request.headers)))) return tooMany();
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ ...errorPayload('SYS_VALIDATION'), error: body.error.issues[0]?.message ?? 'Invalid ballot.' }, 400);
    if (new Set(body.data.optionIds).size !== body.data.optionIds.length) return json(errorPayload('RUN_INVALID_SELECTION', { message: 'Invalid ballot. Remove duplicate selections and try again.' }), 400);
    if ((!body.data.optionIds.length && !body.data.abstain) || (body.data.optionIds.length > 0 && body.data.abstain)) {
      return json(errorPayload('RUN_INVALID_SELECTION', { message: 'Choose a candidate or explicitly select abstain.' }), 400);
    }
    const db = getDb();
    const [row] = await db.select({ round: runoffRounds, tie: tieResolutions, election: elections, voterId: voters.id, membershipRecordId: voters.membershipRecordId, voted: runoffParticipants.hasVoted })
      .from(runoffParticipants).innerJoin(runoffRounds, eq(runoffRounds.id, runoffParticipants.runoffRoundId))
      .innerJoin(tieResolutions, eq(tieResolutions.id, runoffRounds.tieResolutionId))
      .innerJoin(elections, eq(elections.id, runoffRounds.electionId)).innerJoin(voters, eq(voters.id, runoffParticipants.voterId))
      .where(eq(runoffParticipants.tokenHash, hashToken(body.data.token))).limit(1);
    if (!row) return json(errorPayload('RUN_INVALID_LINK', { message: 'This runoff link is unavailable.' }), 404);
    if (row.voted) return json(errorPayload('RUN_ALREADY_RECORDED'), 409);
    if (row.election.voterVerificationMethod !== 'legacy') {
      const session = await validateMembershipSessionToken(cookieFrom(request, MEMBERSHIP_SESSION_COOKIE), row.election.id, 'voter');
      if (!session || !row.membershipRecordId || session.membershipRecordId !== row.membershipRecordId) return json({ ...errorPayload('VOT_MEMBERSHIP_REQUIRED'), code: 'session' }, 401);
    }
    if (row.election.votingLocation === 'venue_only' && !(await presenceOk(row.election, cookieFrom(request, PRESENCE_COOKIE), row.voterId))) return json(errorPayload('VOT_VENUE_REQUIRED', { message: 'Scan the active venue code to continue.' }), 403);
    const chosen = body.data.optionIds;
    if (chosen.some((id) => !row.tie.tiedOptionIds.includes(id))) return json(errorPayload('RUN_INVALID_SELECTION', { message: 'Choose only from the tied contestants.' }), 400);
    const needed = Math.max(1, row.tie.seats - row.tie.fixedWinnerOptionIds.length);
    if (chosen.length > needed) return json(errorPayload('RUN_INVALID_SELECTION', { message: `Choose up to ${needed} contestant(s), or abstain.` }), 400);
    const payload = serializeRunoffChoices(chosen);
    const expectedBallots = chosen.length || 1;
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
      choices AS (
        SELECT x.option_id FROM jsonb_to_recordset(${payload}::jsonb) AS x(option_id uuid)
      ),
      inserted AS (
        INSERT INTO ballots (election_id, runoff_round_id, option_id, "position", cast_bucket)
        SELECT e.election_id, e.runoff_round_id, c.option_id, e.position, date_trunc('hour', now())
        FROM eligible e CROSS JOIN choices c
        WHERE (SELECT count(*) FROM choices) = ${expectedBallots}
        RETURNING runoff_round_id
      ),
      marked AS (
        UPDATE runoff_participants p SET has_voted = true, voted_at = date_trunc('day', now())
        FROM eligible e
        WHERE p.runoff_round_id = e.runoff_round_id
          AND p.token_hash = ${hashToken(body.data.token)}
          AND p.has_voted = false
          AND (SELECT count(*) FROM inserted) = ${expectedBallots}
        RETURNING 1
      )
      SELECT (SELECT count(*) FROM marked)::int AS marked, (SELECT count(*) FROM inserted)::int AS inserted
    `);
    const counts = rowsOf<{ marked: number; inserted: number }>(result)[0];
    if (Number(counts?.marked ?? 0) !== 1) {
      const [latest] = await db.select({ voted: runoffParticipants.hasVoted, status: runoffRounds.status,
        opensAt: runoffRounds.opensAt, closesAt: runoffRounds.closesAt, now: sql<Date>`now()` })
        .from(runoffParticipants).innerJoin(runoffRounds, eq(runoffRounds.id, runoffParticipants.runoffRoundId))
        .where(eq(runoffParticipants.tokenHash, hashToken(body.data.token))).limit(1);
      if (latest?.voted) return json(errorPayload('RUN_ALREADY_RECORDED'), 409);
      if (!latest) return json(errorPayload('RUN_INVALID_LINK'), 404);
      if (['scheduled', 'open'].includes(latest.status) && latest.now < latest.opensAt) return json(errorPayload('RUN_NOT_OPEN'), 403);
      if (!['scheduled', 'open'].includes(latest.status) || latest.now >= latest.closesAt) return json(errorPayload('RUN_CLOSED'), 403);
      return json(errorPayload('RUN_SUBMISSION_UNCERTAIN'), 503);
    }
    if (Number(counts?.inserted ?? 0) !== expectedBallots) return json(errorPayload('RUN_SUBMISSION_UNCERTAIN'), 503);
    return json({ ok: true });
  } catch (error) {
    return json(unexpectedApiError('vote.runoff.submit', error), 500);
  }
}
