/** Integration tests for runoff ballot inserts; requires the isolated TEST_DATABASE_URL branch. */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const HOUR = 3_600_000;
const ORIGIN = 'http://localhost:3000';

type Mods = {
  db: ReturnType<typeof import('@/lib/db/client').getDb>;
  s: typeof import('@/lib/db/schema');
  tokens: typeof import('@/lib/tokens');
  results: typeof import('@/lib/runoff-results');
  api: typeof import('@/app/api/vote/runoff/route');
};
let m: Mods;
const created: string[] = [];

async function setup(seats = 1) {
  const { db, s, tokens } = m;
  const now = Date.now();
  const [election] = await db.insert(s.elections).values({
    title: 'runoff test election',
    type: 'candidate',
    status: 'open',
    opensAt: new Date(now - HOUR),
    closesAt: new Date(now + HOUR),
  }).returning();
  created.push(election!.id);
  const [optionA, optionB] = await db.insert(s.options).values([
    { electionId: election!.id, label: 'Candidate A', position: 'President' },
    { electionId: election!.id, label: 'Candidate B', position: 'President' },
  ]).returning();
  const [tie] = await db.insert(s.tieResolutions).values({
    electionId: election!.id,
    position: 'President',
    seats,
    status: 'runoff',
    resolutionMethod: 'runoff',
    tiedOptionIds: [optionA!.id, optionB!.id],
    fixedWinnerOptionIds: [],
    createdBy: 'test',
  }).returning();
  const [round] = await db.insert(s.runoffRounds).values({
    electionId: election!.id,
    tieResolutionId: tie!.id,
    roundNumber: 1,
    eligibility: 'all_voters',
    opensAt: new Date(now - HOUR),
    closesAt: new Date(now + HOUR),
    status: 'open',
    eligibleVoterCount: 1,
    createdBy: 'test',
  }).returning();
  const [voter] = await db.insert(s.voters).values({
    electionId: election!.id,
    email: `${crypto.randomUUID()}@test.invalid`,
  }).returning();
  const token = tokens.generateToken();
  await db.insert(s.runoffParticipants).values({
    runoffRoundId: round!.id,
    voterId: voter!.id,
    tokenHash: tokens.hashToken(token),
    tokenEnc: 'test-only-encrypted-token-placeholder',
  });
  return { election: election!, round: round!, voter: voter!, token, optionA: optionA!, optionB: optionB! };
}

async function cast(token: string, optionIds: string[], abstain = false) {
  return m.api.POST(new Request(`${ORIGIN}/api/vote/runoff`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ token, optionIds, abstain }),
  }));
}

d('runoff vote insertion (integration)', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = url!;
    m = {
      db: (await import('@/lib/db/client')).getDb(),
      s: await import('@/lib/db/schema'),
      tokens: await import('@/lib/tokens'),
      results: await import('@/lib/runoff-results'),
      api: await import('@/app/api/vote/runoff/route'),
    };
  });
  afterAll(async () => {
    for (const id of created) await m.db.delete(m.s.elections).where(eq(m.s.elections.id, id));
  });

  it('counts either selected candidate in the correct option tally', async () => {
    for (const selected of ['A', 'B'] as const) {
      const state = await setup();
      const option = selected === 'A' ? state.optionA : state.optionB;
      const response = await cast(state.token, [option.id]);
      expect(response.status).toBe(200);
      const result = await m.results.computeRunoffResult(state.round.id);
      expect(result?.participation).toBe(1);
      expect(result?.abstentions).toBe(0);
      expect(result?.options.find((row) => row.id === state.optionA.id)?.votes).toBe(selected === 'A' ? 1 : 0);
      expect(result?.options.find((row) => row.id === state.optionB.id)?.votes).toBe(selected === 'B' ? 1 : 0);
    }
  });

  it('stores an explicit abstention as participation without candidate votes', async () => {
    const state = await setup();
    const response = await cast(state.token, [], true);
    expect(response.status).toBe(200);
    const result = await m.results.computeRunoffResult(state.round.id);
    expect(result).toMatchObject({ participation: 1, abstentions: 1, noResult: true });
    expect(result?.options.map((row) => row.votes)).toEqual([0, 0]);
  });

  it('records each selected option when the tied position permits multiple seats', async () => {
    const state = await setup(2);
    const response = await cast(state.token, [state.optionA.id, state.optionB.id]);
    expect(response.status).toBe(200);
    const result = await m.results.computeRunoffResult(state.round.id);
    expect(result?.options.map((row) => row.votes)).toEqual([1, 1]);
    expect(result?.participation).toBe(1);
  });

  it('rejects an option outside the tied contestants without consuming the link', async () => {
    const state = await setup();
    expect((await cast(state.token, [crypto.randomUUID()])).status).toBe(400);
    const [participant] = await m.db.select().from(m.s.runoffParticipants).where(eq(m.s.runoffParticipants.voterId, state.voter.id));
    expect(participant?.hasVoted).toBe(false);
  });

  it('rejects duplicate submissions without adding another ballot', async () => {
    const state = await setup();
    expect((await cast(state.token, [state.optionA.id])).status).toBe(200);
    expect((await cast(state.token, [state.optionA.id])).status).toBe(409);
    const rows = await m.db.select().from(m.s.ballots).where(eq(m.s.ballots.runoffRoundId, state.round.id));
    expect(rows).toHaveLength(1);
  });

  it('rolls back participant state when a ballot insert fails', async () => {
    const state = await setup();
    const constraint = `test_runoff_insert_fail_${state.round.id.replace(/-/g, '')}`;
    await m.db.execute(sql.raw(`ALTER TABLE ballots ADD CONSTRAINT ${constraint} CHECK (runoff_round_id IS DISTINCT FROM '${state.round.id}'::uuid)`));
    try {
      expect((await cast(state.token, [state.optionA.id])).status).toBe(500);
      const [participant] = await m.db.select().from(m.s.runoffParticipants).where(eq(m.s.runoffParticipants.voterId, state.voter.id));
      const rows = await m.db.select().from(m.s.ballots).where(eq(m.s.ballots.runoffRoundId, state.round.id));
      expect(participant?.hasVoted).toBe(false);
      expect(rows).toHaveLength(0);
    } finally {
      await m.db.execute(sql.raw(`ALTER TABLE ballots DROP CONSTRAINT IF EXISTS ${constraint}`));
    }
  });
});
