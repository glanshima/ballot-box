import { eq, sql } from 'drizzle-orm';
import { getDb, rowsOf } from './db/client';
import { getOptions } from './db/queries';
import { elections, voters, type Option } from './db/schema';
import { hashToken, TOKEN_REGEX } from './tokens';
import type { Choice } from './validators';

export type VoterState =
  | { status: 'invalid' }
  | { status: 'expired' | 'closed' | 'voted'; election: { title: string; opensAt: Date; closesAt: Date; status: 'draft' | 'open' | 'closed' | 'published' } }
  | {
      status: 'not_open';
      election: {
        id: string; title: string; opensAt: Date; closesAt: Date; status: 'draft' | 'open';
        brandingMode: 'none' | 'banner' | 'logos' | 'letterhead';
        brandingLogoLayout: 'left' | 'right' | 'both';
        brandingBannerUrl: string | null; brandingLeftLogoUrl: string | null; brandingRightLogoUrl: string | null;
        brandingOrgName: string | null; brandingOrgAddress: string | null; brandingOrgPhone: string | null;
        brandingOrgEmail: string | null; brandingOrgWebsite: string | null;
      };
    }
  | {
      status: 'ok';
      voterId: string;
      election: { id: string; title: string; description: string | null; type: 'candidate' | 'poll'; opensAt: Date; closesAt: Date; positionSeats: Record<string, number> };
      options: Option[];
    };

/** A voter is addressed either by personal token hash (personal path) or by id (claim session path). */
export type VoterRef = { tokenHash: string } | { voterId: string };

/**
 * Resolve a token hash to a voter state. All time comparisons use the DATABASE
 * clock (`now()`), never the app server's.
 */
export const lookupByHash = (hash: string) => lookupByRef({ tokenHash: hash });

export async function lookupByRef(ref: VoterRef): Promise<VoterState> {
  const db = getDb();
  const [row] = await db
    .select({
      voterId: voters.id,
      hasVoted: voters.hasVoted,
      expiresAt: voters.tokenExpiresAt,
      electionId: elections.id,
      title: elections.title,
      description: elections.description,
      type: elections.type,
      status: elections.status,
      opensAt: elections.opensAt,
      closesAt: elections.closesAt,
      brandingMode: elections.brandingMode,
      brandingLogoLayout: elections.brandingLogoLayout,
      brandingBannerUrl: elections.brandingBannerUrl,
      brandingLeftLogoUrl: elections.brandingLeftLogoUrl,
      brandingRightLogoUrl: elections.brandingRightLogoUrl,
      brandingOrgName: elections.brandingOrgName,
      brandingOrgAddress: elections.brandingOrgAddress,
      brandingOrgPhone: elections.brandingOrgPhone,
      brandingOrgEmail: elections.brandingOrgEmail,
      brandingOrgWebsite: elections.brandingOrgWebsite,
      positionSeats: elections.positionSeats,
      now: sql<string>`now()`,
    })
    .from(voters)
    .innerJoin(elections, eq(elections.id, voters.electionId))
    .where('tokenHash' in ref ? eq(voters.tokenHash, ref.tokenHash) : eq(voters.id, ref.voterId))
    .limit(1);

  // Unknown token -> generic "invalid". Never reveals whether an email exists.
  if (!row) return { status: 'invalid' };
  const now = new Date(row.now);
  const schedule = { title: row.title, opensAt: row.opensAt, closesAt: row.closesAt, status: row.status };
  if (row.hasVoted) return { status: 'voted', election: schedule };
  // The personal-token expiry only applies to the personal path; a claim session has its own TTL.
  // Election schedule is authoritative: when an open election's close time was extended,
  // an older expiry timestamp must not make its still-current (unrotated) link expire early.
  const tokenExpiresAt = row.expiresAt && row.expiresAt < row.closesAt ? row.closesAt : row.expiresAt;
  if ('tokenHash' in ref && (!tokenExpiresAt || tokenExpiresAt <= now)) return { status: 'expired', election: schedule };
  if (row.status === 'closed' || row.status === 'published' || now >= row.closesAt) return { status: 'closed', election: schedule };
  if (row.status !== 'open' || now < row.opensAt) return {
    status: 'not_open',
    election: {
      id: row.electionId,
      title: row.title,
      opensAt: row.opensAt,
      closesAt: row.closesAt,
      status: row.status,
      brandingMode: row.brandingMode,
      brandingLogoLayout: row.brandingLogoLayout,
      brandingBannerUrl: row.brandingBannerUrl,
      brandingLeftLogoUrl: row.brandingLeftLogoUrl,
      brandingRightLogoUrl: row.brandingRightLogoUrl,
      brandingOrgName: row.brandingOrgName,
      brandingOrgAddress: row.brandingOrgAddress,
      brandingOrgPhone: row.brandingOrgPhone,
      brandingOrgEmail: row.brandingOrgEmail,
      brandingOrgWebsite: row.brandingOrgWebsite,
    },
  };

  return {
    status: 'ok',
    voterId: row.voterId,
    election: {
      id: row.electionId,
      title: row.title,
      description: row.description,
      type: row.type,
      opensAt: row.opensAt,
      closesAt: row.closesAt,
      positionSeats: row.positionSeats,
    },
    options: await getOptions(row.electionId),
  };
}

export async function lookupVoter(rawToken: string): Promise<VoterState> {
  if (!TOKEN_REGEX.test(rawToken)) return { status: 'invalid' };
  return lookupByHash(hashToken(rawToken));
}

// ---------- ballot structure & validation (pure) ----------

export type BallotGroup<T> = { position: string | null; options: T[]; seats: number };

/** Group options by position, preserving order of first appearance. Polls = one group (position null). */
export function groupOptions<T extends { position: string | null }>(opts: T[], positionSeats: Record<string, number> = {}): BallotGroup<T>[] {
  const map = new Map<string, BallotGroup<T>>();
  for (const o of opts) {
    const key = o.position ?? '';
    if (!map.has(key)) map.set(key, { position: o.position ?? null, options: [], seats: Math.max(1, positionSeats[key] ?? 1) });
    map.get(key)!.options.push(o);
  }
  return [...map.values()];
}

/**
 * Returns an error string, or null when `choices` is a valid ballot:
 * exactly one entry (an option or an explicit abstain) per position, and every
 * chosen option belongs to this election AND to that position.
 */
export function validateChoices(opts: { id: string; position: string | null }[], choices: Choice[], positionSeats: Record<string, number> = {}): string | null {
  const byId = new Map(opts.map((o) => [o.id, o]));
  const positions = new Set(opts.map((o) => o.position ?? ''));
  const byPosition = new Map<string, Choice[]>();
  for (const c of choices) {
    const key = c.position ?? '';
    if (!positions.has(key)) return 'Unknown position.';
    const list = byPosition.get(key) ?? [];
    list.push(c); byPosition.set(key, list);
    if (c.optionId !== null) {
      const o = byId.get(c.optionId);
      if (!o) return 'Option does not belong to this election.';
      if ((o.position ?? '') !== key) return 'Option does not belong to this position.';
    }
  }
  if (byPosition.size !== positions.size) return 'Choose at least one candidate or abstain for every position.';
  for (const [position, list] of byPosition) {
    const seats = Math.max(1, positionSeats[position] ?? 1);
    if (list.length > seats) return seats === 1 ? 'More than one choice for a position.' : `Choose no more than ${seats} candidate(s) for ${position || 'this poll'}.`;
    if (list.some((choice) => choice.optionId === null) && (list.length !== 1 || list[0]?.optionId !== null)) return 'Abstain cannot be combined with a candidate choice.';
    const ids = list.flatMap((c) => c.optionId ? [c.optionId] : []);
    if (new Set(ids).size !== ids.length) return 'A candidate cannot be selected more than once.';
  }
  return null;
}

export type CastResult =
  | { ok: true }
  | { ok: false; code: 'invalid' | 'expired' | 'not_open' | 'closed' | 'voted' | 'invalid_choice' };

/**
 * ATOMIC VOTE (single SQL statement).
 *
 * Neon's HTTP driver cannot run interactive transactions, so everything happens
 * in ONE statement: a data-modifying CTE. Postgres executes it atomically.
 *   - `upd` flips has_voted only if the voter is unused, the token is unexpired
 *     and the election is open within opens_at..closes_at (DB clock), and every
 *     submitted option belongs to the voter's election.
 *   - `ins` inserts the ballot rows FROM `upd`, so zero updated voters => zero ballots.
 * Under READ COMMITTED, concurrent submissions with the same token serialise on
 * the voter row; the losers re-evaluate `has_voted = false` and update nothing.
 * Ballot rows carry no voter reference, a random id, and an hour-rounded bucket.
 */
export async function castVote(rawToken: string, choices: Choice[]): Promise<CastResult> {
  if (!TOKEN_REGEX.test(rawToken)) return { ok: false, code: 'invalid' };
  return castVoteFor({ tokenHash: hashToken(rawToken) }, choices);
}

/** Claim-session path: same atomic statement, same `has_voted` guard, so no double voting across paths. */
export const castVoteForVoter = (voterId: string, choices: Choice[]) => castVoteFor({ voterId }, choices);

export async function castVoteFor(ref: VoterRef, choices: Choice[]): Promise<CastResult> {
  const state = await lookupByRef(ref);
  if (state.status !== 'ok') return { ok: false, code: state.status };
  if (validateChoices(state.options, choices, state.election.positionSeats) !== null) return { ok: false, code: 'invalid_choice' };
  const byToken = 'tokenHash' in ref;
  const match = byToken ? sql`v.token_hash = ${ref.tokenHash}` : sql`v.id = ${ref.voterId}`;
  const notExpired = byToken ? sql`AND v.token_expires_at > now()` : sql``;

  const payload = JSON.stringify(choices.map((c) => ({ position: c.position ?? '', option_id: c.optionId })));
  const db = getDb();
  const res = await db.execute(sql`
    WITH c AS (
      SELECT NULLIF(x."position", '') AS "position", x.option_id
      FROM jsonb_to_recordset(${payload}::jsonb) AS x("position" text, option_id uuid)
    ),
    upd AS (
      UPDATE voters v
      SET has_voted = true, voted_at = date_trunc('day', now())
      FROM elections e
      WHERE ${match}
        AND v.has_voted = false
        ${notExpired}
        AND e.id = v.election_id
        AND e.status = 'open'
        AND now() >= e.opens_at
        AND now() < e.closes_at
        AND NOT EXISTS (
          SELECT 1 FROM c
          WHERE c.option_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM options o WHERE o.id = c.option_id AND o.election_id = v.election_id)
        )
      RETURNING v.election_id
    ),
    ins AS (
      INSERT INTO ballots (election_id, option_id, "position", cast_bucket)
      SELECT upd.election_id, c.option_id, c."position", date_trunc('hour', now())
      FROM upd CROSS JOIN c
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM upd)::int AS updated, (SELECT count(*) FROM ins)::int AS inserted
  `);

  const updated = Number(rowsOf<{ updated: number }>(res)[0]?.updated ?? 0);
  if (updated === 0) {
    // Lost a race or state changed between lookup and write: report the real reason.
    const again = await lookupByRef(ref);
    return { ok: false, code: again.status === 'ok' ? 'voted' : again.status };
  }
  return { ok: true };
}
