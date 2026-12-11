import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { generateOtp, identifierHash, isVoterPinValid, otpHash, safeEqual, verifyAccessCode, verifyDummyAccessCode } from './crypto';
import { getDb, rowsOf } from './db/client';
import { elections, presenceOverrides, voteClaimOtps, voters, type Election } from './db/schema';
import { channelBudget, otpReservePct, recordSent, sentToday } from './messaging/outbox';
import { otpChannelsFor, remainingBudget } from './messaging/channels';
import { sendMessage, type Channel } from './messaging';
import { renderTemplate } from './messaging/templates';
import { bumpCounter } from './ratelimit';
import { hashToken, TOKEN_REGEX } from './tokens';
import type { Identifier } from './phone';
import { PRESENCE_COOKIE, presenceSatisfies, readPresenceCookie } from './venue';
import { requireSecret } from './crypto';

export const OTP_TTL_MS = 10 * 60_000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_COOLDOWN_MS = 60_000;
export const CODE_MAX_FAILURES = 5;
export const GENERIC_UNAVAILABLE = 'Codes by message are unavailable right now. Use your access code or contact your election officer.';

/** Shared-link election, only if shared voting is on and the election is open now (DB clock). */
export async function resolveSharedElection(rawToken: string): Promise<Election | null> {
  if (!TOKEN_REGEX.test(rawToken)) return null;
  const [e] = await getDb()
    .select()
    .from(elections)
    .where(
      and(
        eq(elections.publicVoteTokenHash, hashToken(rawToken)),
        eq(elections.sharedVotingEnabled, true),
        eq(elections.status, 'open'),
        sql`now() >= ${elections.opensAt} AND now() < ${elections.closesAt}`,
      ),
    )
    .limit(1);
  return e?.sharingCategories?.voting === true ? e : null;
}

/** Resolve the shared link for its public page, including the PIN-only setup window. */
export async function resolveSharedElectionPage(rawToken: string): Promise<{ election: Election; phase: 'setup' | 'waiting' | 'voting' | 'closed' } | null> {
  if (!TOKEN_REGEX.test(rawToken)) return null;
  const [e] = await getDb().select().from(elections).where(and(
    eq(elections.publicVoteTokenHash, hashToken(rawToken)),
    eq(elections.sharedVotingEnabled, true),
    sql`(status IN ('draft', 'open', 'closed', 'published'))`,
  )).limit(1);
  if (!e || e.sharingCategories?.voting !== true) return null;
  const [{ now } = {}] = rowsOf<{ now: Date }>(await getDb().execute(sql`SELECT now() AS now`));
  if (!now) return null;
  const current = new Date(now);
  if (e.status === 'closed' || e.status === 'published' || (e.status === 'open' && current >= e.closesAt)) return { election: e, phase: 'closed' };
  if (current < e.opensAt) return { election: e, phase: e.pinSetupBeforeOpen ? 'setup' : 'waiting' };
  if (e.status === 'open' && current < e.closesAt) return { election: e, phase: 'voting' };
  return { election: e, phase: 'waiting' };
}

/** PIN setup is allowed only while configured and before the election's opening time. */
export async function resolveSharedElectionForPinSetup(rawToken: string): Promise<Election | null> {
  if (!TOKEN_REGEX.test(rawToken)) return null;
  const [e] = await getDb().select().from(elections).where(and(
    eq(elections.publicVoteTokenHash, hashToken(rawToken)),
    eq(elections.sharedVotingEnabled, true),
    eq(elections.pinSetupBeforeOpen, true),
    sql`((status = 'draft' AND now() < ${elections.opensAt}) OR (status = 'open' AND now() >= ${elections.opensAt} AND now() < ${elections.closesAt}))`,
  )).limit(1);
  return e?.sharingCategories?.voting === true ? e : null;
}

/** Verification options depend on identifier SYNTAX and election config only, never on whether the voter exists. */
export function verificationOptions(election: Pick<Election, 'allowOtp' | 'deliveryChannels'>, id: Identifier) {
  const channels = election.allowOtp ? otpChannelsFor(id.kind, election.deliveryChannels as Channel[]) : [];
  return { otpChannels: channels, accessCode: true };
}

export async function findVoter(electionId: string, id: Identifier) {
  const [v] = await getDb()
    .select()
    .from(voters)
    .where(and(eq(voters.electionId, electionId), id.kind === 'email' ? eq(voters.email, id.value) : eq(voters.phone, id.value)))
    .limit(1);
  return v ?? null;
}

/** Lazy purge: OTP rows are deleted once consumed or expired (the daily cron repeats this). */
export const purgeExpiredOtps = (electionId?: string) =>
  getDb().delete(voteClaimOtps).where(and(lt(voteClaimOtps.expiresAt, sql`now() - interval '0 seconds'`), electionId ? eq(voteClaimOtps.electionId, electionId) : undefined));

export type OtpRequest = { status: 'accepted' } | { status: 'unavailable' } | { status: 'cooldown' };

/**
 * Create an OTP row for EVERY syntactically valid identifier (known or not) so DB work is equal, then,
 * only if the voter exists, return a `deliver` thunk the route runs after responding (`after()`), so
 * response timing is identical. The OTP row has no voter reference.
 */
export async function requestOtp(
  election: Election,
  id: Identifier,
  channel: Channel,
): Promise<{ result: OtpRequest; deliver?: () => Promise<void> }> {
  const db = getDb();
  await purgeExpiredOtps(election.id);
  const allowed = verificationOptions(election, id).otpChannels;
  if (!allowed.includes(channel)) return { result: { status: 'unavailable' } };

  // Per-channel daily budget (OTPs may use the whole budget) and per-election daily cap (2 x voters).
  const { sent } = await sentToday(channel);
  if (remainingBudget(channelBudget(channel), otpReservePct(), sent, 'otp') <= 0) return { result: { status: 'unavailable' } };
  const [{ n }] = rowsOf<{ n: number }>(await db.execute(sql`SELECT count(*)::int AS n FROM voters WHERE election_id = ${election.id}`)) as [{ n: number }];
  const count = await bumpCounter(`otp:${election.id}:${new Date().toISOString().slice(0, 10)}`, 86_400);
  if (count !== null && count > Math.max(10, 2 * Number(n))) return { result: { status: 'unavailable' } };

  const ih = identifierHash(election.id, id.value);
  const [last] = await db
    .select({ createdAt: voteClaimOtps.createdAt })
    .from(voteClaimOtps)
    .where(and(eq(voteClaimOtps.electionId, election.id), eq(voteClaimOtps.identifierHash, ih)))
    .orderBy(sql`created_at desc`)
    .limit(1);
  if (last && Date.now() - last.createdAt.getTime() < OTP_COOLDOWN_MS) return { result: { status: 'cooldown' } };

  const code = generateOtp();
  await db.insert(voteClaimOtps).values({
    electionId: election.id,
    identifierHash: ih,
    channel,
    codeHash: otpHash(election.id, id.value, code),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });

  const voter = await findVoter(election.id, id);
  if (!voter) return { result: { status: 'accepted' } }; // dummy path: same shape, nothing is sent

  const deliver = async () => {
    const r = renderTemplate('otp', channel, { electionTitle: election.title, code, minutes: '10', branding: election });
    const res = await sendMessage(channel, { to: id.value, fromName: election.brandingMode && election.brandingMode !== 'none' && election.brandingOrgName ? `${election.brandingOrgName.trim().slice(0, 70)} via Ballot Box` : undefined, subject: r.subject, text: r.text, html: r.html, templateKey: 'otp', vars: r.whatsappVars });
    if (res.ok) await recordSent(channel, true); // counted against the channel budget; no voter reference stored
  };
  return { result: { status: 'accepted' }, deliver };
}

/**
 * Verify an OTP. Single consume (DELETE ... RETURNING has exactly one winner), max 5 attempts per code.
 * Unknown identifiers go through the same hash + DB work so timing does not reveal existence.
 */
export async function verifyOtp(election: Election, id: Identifier, code: string): Promise<{ ok: true; voterId: string } | { ok: false }> {
  const db = getDb();
  await purgeExpiredOtps(election.id);
  const ih = identifierHash(election.id, id.value);
  const [row] = await db
    .select()
    .from(voteClaimOtps)
    .where(and(eq(voteClaimOtps.electionId, election.id), eq(voteClaimOtps.identifierHash, ih), isNull(voteClaimOtps.consumedAt), gt(voteClaimOtps.expiresAt, new Date())))
    .orderBy(sql`created_at desc`)
    .limit(1);

  const submitted = otpHash(election.id, id.value, code.replace(/\D/g, ''));
  if (!row) {
    safeEqual(submitted, submitted); // keep the work comparable
    await findVoter(election.id, id);
    return { ok: false };
  }
  // Count the attempt first; the guard makes the cap atomic.
  const bumped = await db
    .update(voteClaimOtps)
    .set({ attempts: sql`${voteClaimOtps.attempts} + 1` })
    .where(and(eq(voteClaimOtps.id, row.id), lt(voteClaimOtps.attempts, OTP_MAX_ATTEMPTS)))
    .returning({ id: voteClaimOtps.id });
  if (bumped.length === 0) {
    await db.delete(voteClaimOtps).where(eq(voteClaimOtps.id, row.id));
    return { ok: false };
  }
  if (!safeEqual(submitted, row.codeHash)) return { ok: false };
  const consumed = await db.delete(voteClaimOtps).where(eq(voteClaimOtps.id, row.id)).returning({ id: voteClaimOtps.id });
  if (consumed.length === 0) return { ok: false }; // lost a race: already consumed
  const voter = await findVoter(election.id, id);
  return voter ? { ok: true, voterId: voter.id } : { ok: false };
}

/** Lockout length: 15 min, doubling per previous lockout, capped at 24 h. */
export const lockoutMinutes = (previousLockouts: number) => Math.min(24 * 60, 15 * 2 ** Math.max(0, previousLockouts));

/**
 * Verify identifier + access code. Generic failure always. Unknown identifier, locked voter or voter
 * without a code all run a dummy scrypt so timing matches. 5 consecutive failures lock the voter.
 */
export async function verifyAccessCodeFor(election: Election, id: Identifier, code: string): Promise<{ ok: true; voterId: string } | { ok: false }> {
  const db = getDb();
  const voter = await findVoter(election.id, id);
  const locked = !!voter?.codeLockedUntil && voter.codeLockedUntil > new Date();
  if (!voter || !voter.accessCodeHash || locked) {
    await verifyDummyAccessCode(code);
    return { ok: false };
  }
  if (await verifyAccessCode(code, voter.accessCodeHash)) {
    await db.update(voters).set({ codeFailedAttempts: 0 }).where(eq(voters.id, voter.id));
    return { ok: true, voterId: voter.id };
  }
  // Atomic increment; the voter that crosses the threshold is locked in the same statement.
  await db.execute(sql`
    UPDATE voters SET
      code_failed_attempts = CASE WHEN code_failed_attempts + 1 >= ${CODE_MAX_FAILURES} THEN 0 ELSE code_failed_attempts + 1 END,
      code_locked_until = CASE WHEN code_failed_attempts + 1 >= ${CODE_MAX_FAILURES}
        THEN now() + (LEAST(24 * 60, 15 * power(2, code_lockouts)) || ' minutes')::interval ELSE code_locked_until END,
      code_lockouts = CASE WHEN code_failed_attempts + 1 >= ${CODE_MAX_FAILURES} THEN code_lockouts + 1 ELSE code_lockouts END
    WHERE id = ${voter.id}`);
  return { ok: false };
}

/** PIN verification uses a separate hash field so an admin-issued access code is never overwritten. */
export async function verifyVoterPinFor(election: Election, id: Identifier, pin: string): Promise<{ ok: true; voterId: string } | { ok: false }> {
  const voter = await findVoter(election.id, id);
  const locked = !!voter?.codeLockedUntil && voter.codeLockedUntil > new Date();
  if (!voter || !voter.voterPinHash || locked || !isVoterPinValid(pin, { pattern: election.voterPinPattern, length: election.voterPinLength })) {
    await verifyDummyAccessCode(pin);
    return { ok: false };
  }
  if (await verifyAccessCode(pin, voter.voterPinHash)) {
    await getDb().update(voters).set({ codeFailedAttempts: 0 }).where(eq(voters.id, voter.id));
    return { ok: true, voterId: voter.id };
  }
  await getDb().execute(sql`
    UPDATE voters SET
      code_failed_attempts = CASE WHEN code_failed_attempts + 1 >= ${CODE_MAX_FAILURES} THEN 0 ELSE code_failed_attempts + 1 END,
      code_locked_until = CASE WHEN code_failed_attempts + 1 >= ${CODE_MAX_FAILURES}
        THEN now() + (LEAST(24 * 60, 15 * power(2, code_lockouts)) || ' minutes')::interval ELSE code_locked_until END,
      code_lockouts = CASE WHEN code_failed_attempts + 1 >= ${CODE_MAX_FAILURES} THEN code_lockouts + 1 ELSE code_lockouts END
    WHERE id = ${voter.id}`);
  return { ok: false };
}

// ---------- Venue presence gate (shared by identify, verify and cast on both paths) ----------

/** True when the election is anywhere-voting, the presence cookie satisfies it, or the voter has a live override. */
export async function presenceOk(election: Election, cookieValue: string | undefined, voterId?: string): Promise<boolean> {
  if (election.votingLocation !== 'venue_only') return true;
  const claims = readPresenceCookie(requireSecret('VENUE_PASS_SECRET'), cookieValue, election.id);
  if (presenceSatisfies(claims, election.requireGeofence)) return true;
  return voterId ? hasLiveOverride(election.id, voterId) : false;
}

/** 'ok' | 'scan' (need the rotating QR) | 'geo' (QR done, location check still needed). */
export async function presenceState(election: Election, cookieValue: string | undefined, voterId?: string): Promise<'ok' | 'scan' | 'geo'> {
  if (election.votingLocation !== 'venue_only') return 'ok';
  if (voterId && (await hasLiveOverride(election.id, voterId))) return 'ok';
  const claims = readPresenceCookie(requireSecret('VENUE_PASS_SECRET'), cookieValue, election.id);
  if (!claims) return 'scan';
  return presenceSatisfies(claims, election.requireGeofence) ? 'ok' : 'geo';
}

export async function hasLiveOverride(electionId: string, voterId: string): Promise<boolean> {
  const [o] = await getDb()
    .select({ id: presenceOverrides.id })
    .from(presenceOverrides)
    .where(and(eq(presenceOverrides.electionId, electionId), eq(presenceOverrides.voterId, voterId), isNull(presenceOverrides.usedAt), gt(presenceOverrides.expiresAt, sql`now()`)))
    .limit(1);
  return !!o;
}

/** Single use: marked used atomically; only one concurrent caller can win. */
export async function consumeOverride(electionId: string, voterId: string): Promise<boolean> {
  const r = await getDb()
    .update(presenceOverrides)
    .set({ usedAt: new Date() })
    .where(and(eq(presenceOverrides.electionId, electionId), eq(presenceOverrides.voterId, voterId), isNull(presenceOverrides.usedAt), gt(presenceOverrides.expiresAt, sql`now()`)))
    .returning({ id: presenceOverrides.id });
  return r.length > 0;
}

export { PRESENCE_COOKIE };
