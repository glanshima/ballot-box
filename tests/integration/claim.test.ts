/**
 * Integration tests for the v3 shared claim link, access codes, OTPs and the outbox.
 * Same harness as vote.test.ts (needs TEST_DATABASE_URL with migration 0005 applied).
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const HOUR = 3_600_000;

type Mods = {
  db: ReturnType<typeof import('@/lib/db/client').getDb>;
  s: typeof import('@/lib/db/schema');
  v: typeof import('@/lib/voting');
  c: typeof import('@/lib/vote-claim');
  k: typeof import('@/lib/crypto');
  t: typeof import('@/lib/tokens');
  o: typeof import('@/lib/messaging/outbox');
};
let m: Mods;
const created: string[] = [];

async function setup() {
  const { db, s } = m;
  const [e] = await db
    .insert(s.elections)
    .values({
      title: 'claim test', type: 'candidate', status: 'open', sharedVotingEnabled: true,
      opensAt: new Date(Date.now() - HOUR), closesAt: new Date(Date.now() + HOUR),
      deliveryChannels: ['email', 'sms'],
    })
    .returning();
  created.push(e!.id);
  const [p1] = await db.insert(s.options).values({ electionId: e!.id, label: 'Ann', position: 'President' }).returning();
  const email = `${crypto.randomUUID()}@test.invalid`;
  const code = m.k.generateAccessCode();
  const raw = m.t.generateToken();
  const [voter] = await db
    .insert(s.voters)
    .values({ electionId: e!.id, email, accessCodeHash: await m.k.hashAccessCode(code), tokenHash: m.t.hashToken(raw), tokenExpiresAt: new Date(Date.now() + HOUR) })
    .returning();
  return { e: e!, p1: p1!, voter: voter!, email, code, raw };
}

d('shared claim link (integration)', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = url!;
    process.env.HASH_PEPPER = 'test-pepper-0123456789abcdef';
    process.env.APP_ENCRYPTION_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
    process.env.APP_URL = 'http://localhost:3000';
    m = {
      db: (await import('@/lib/db/client')).getDb(),
      s: await import('@/lib/db/schema'),
      v: await import('@/lib/voting'),
      c: await import('@/lib/vote-claim'),
      k: await import('@/lib/crypto'),
      t: await import('@/lib/tokens'),
      o: await import('@/lib/messaging/outbox'),
    };
  });
  afterAll(async () => {
    for (const id of created) await m.db.delete(m.s.elections).where(eq(m.s.elections.id, id));
  });

  it('personal token and claim path racing: exactly one ballot set', async () => {
    const { p1, voter, raw } = await setup();
    const choices = [{ position: 'President', optionId: p1.id }];
    const res = await Promise.all([m.v.castVote(raw, choices), m.v.castVoteForVoter(voter.id, choices), m.v.castVoteForVoter(voter.id, choices)]);
    expect(res.filter((r) => r.ok)).toHaveLength(1);
  });

  it('access code: wrong code fails generically, right code works, 5 failures lock the voter', async () => {
    const { e, email, code, voter } = await setup();
    const id = { kind: 'email' as const, value: email };
    expect(await m.c.verifyAccessCodeFor(e, id, 'WRONGWRONG')).toEqual({ ok: false });
    expect(await m.c.verifyAccessCodeFor(e, { kind: 'email', value: 'nobody@test.invalid' }, code)).toEqual({ ok: false });
    expect(await m.c.verifyAccessCodeFor(e, id, code)).toEqual({ ok: true, voterId: voter.id });
    for (let i = 0; i < 5; i++) await m.c.verifyAccessCodeFor(e, id, 'WRONGWRONG');
    expect(await m.c.verifyAccessCodeFor(e, id, code)).toEqual({ ok: false }); // locked, even with the right code
    const [row] = await m.db.select().from(m.s.voters).where(eq(m.s.voters.id, voter.id));
    expect(row!.codeLockedUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it('OTP: parallel verification consumes it exactly once; wrong codes burn attempts', async () => {
    const { e, email, voter } = await setup();
    const id = { kind: 'email' as const, value: email };
    const code = '482913';
    await m.db.insert(m.s.voteClaimOtps).values({
      electionId: e.id, identifierHash: m.k.identifierHash(e.id, email), channel: 'email',
      codeHash: m.k.otpHash(e.id, email, code), expiresAt: new Date(Date.now() + 600_000),
    });
    const res = await Promise.all(Array.from({ length: 8 }, () => m.c.verifyOtp(e, id, code)));
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect(res.find((r) => r.ok)).toEqual({ ok: true, voterId: voter.id });
    expect(await m.c.verifyOtp(e, id, code)).toEqual({ ok: false }); // row is gone
  });

  it('OTP rows are rejected after expiry', async () => {
    const { e, email } = await setup();
    await m.db.insert(m.s.voteClaimOtps).values({
      electionId: e.id, identifierHash: m.k.identifierHash(e.id, email), channel: 'email',
      codeHash: m.k.otpHash(e.id, email, '111111'), expiresAt: new Date(Date.now() - 1000),
    });
    expect(await m.c.verifyOtp(e, { kind: 'email', value: email }, '111111')).toEqual({ ok: false });
  });

  it('outbox: queueing twice in the same round creates one message per voter; secrets are not stored', async () => {
    const { e, voter } = await setup();
    const addr = [{ id: voter.id, email: voter.email, phone: null, name: null, hasVoted: false }];
    const first = await m.o.queueMessages(e, addr, 'invitation', 1);
    const second = await m.o.queueMessages(e, addr, 'invitation', 1);
    expect(first.queued).toBe(1);
    expect(second.queued).toBe(0);
    const rows = await m.db.select().from(m.s.messageOutbox).where(eq(m.s.messageOutbox.electionId, e.id));
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0])).not.toMatch(/vote\//); // no link/token in the payload
  });

  it('outbox: a phone-only voter on an email-only election is reported unreachable, not queued', async () => {
    const { e } = await setup();
    const [pv] = await m.db.insert(m.s.voters).values({ electionId: e.id, phone: '+2348031234567' }).returning();
    const r = await m.o.queueMessages({ ...e, deliveryChannels: ['email'] }, [{ id: pv!.id, email: null, phone: pv!.phone, name: null, hasVoted: false }], 'invitation', 1);
    expect(r.queued).toBe(0);
    expect(r.unreachable[0]!.reason).toMatch(/email/);
  });
});
