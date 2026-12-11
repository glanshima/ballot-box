import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { membershipOtps, membershipRecords, voters, type Election } from '@/lib/db/schema';
import { generateOtp, identifierHash, otpHash, safeEqual } from '@/lib/crypto';
import { membershipNumberHash, normalizeMembershipNumber, maskPhone } from './identity';
import { normaliseEmail, normalisePhone } from '@/lib/phone';
import { sendMessage } from '@/lib/messaging';
import { channelBudget, otpReservePct, recordSent, sentToday } from '@/lib/messaging/outbox';
import { remainingBudget } from '@/lib/messaging/channels';
import type { MembershipParticipant } from './session';
import { getEnv } from '@/lib/env';
import { renderElectionEmailShell } from '@/lib/email-branding';

export type MembershipMethod = 'email' | 'phone' | 'membership_number';
export type VerificationIdentity = { record: typeof membershipRecords.$inferSelect; target: string; channel: 'email' | 'sms' };

export function configuredMethod(election: Election, participant: MembershipParticipant): string {
  return participant === 'voter' ? election.voterVerificationMethod
    : participant === 'nominator' ? election.nominatorVerificationMethod
      : election.contestantVerificationMethod;
}

export async function resolveMembershipIdentity(
  election: Election,
  method: MembershipMethod,
  credential: string,
  contact?: string,
): Promise<VerificationIdentity | null> {
  const db = getDb();
  let row: typeof membershipRecords.$inferSelect | undefined;
  let target: string | null = null;
  let channel: 'email' | 'sms' = 'sms';
  if (method === 'membership_number') {
    let number: string;
    try { number = normalizeMembershipNumber(credential, election.membershipNumberFormat, election.membershipNumberMaxLength); }
    catch { return null; }
    const hash = membershipNumberHash(election.id, number, election.membershipNumberFormat);
    const found = await db.select().from(membershipRecords).where(and(eq(membershipRecords.electionId, election.id), eq(membershipRecords.membershipNumberHash, hash), eq(membershipRecords.status, 'active'))).limit(2);
    if (election.sharedMembershipIdsEnabled) {
      const parsedContact = contact ? normalisePhone(contact, getEnv().DEFAULT_COUNTRY_CALLING_CODE) : null;
      if (!parsedContact?.ok) return null;
      row = found.find((candidate) => candidate.phone === parsedContact.e164);
    } else if (found.length === 1) row = found[0];
    target = row?.phone ?? null;
    channel = 'sms';
  } else if (method === 'email') {
    target = normaliseEmail(credential);
    channel = 'email';
    const found = await db.select().from(membershipRecords).where(and(eq(membershipRecords.electionId, election.id), eq(membershipRecords.email, target), eq(membershipRecords.status, 'active'))).limit(2);
    if (found.length === 1) row = found[0];
  } else {
    const parsed = normalisePhone(credential, getEnv().DEFAULT_COUNTRY_CALLING_CODE);
    if (!parsed.ok) return null;
    target = parsed.e164;
    channel = 'sms';
    const found = await db.select().from(membershipRecords).where(and(eq(membershipRecords.electionId, election.id), eq(membershipRecords.phone, target), eq(membershipRecords.status, 'active'))).limit(2);
    if (found.length === 1) row = found[0];
  }
  return row && target ? { record: row, target, channel } : null;
}

export async function startMembershipOtp(args: {
  election: Election; participant: MembershipParticipant; identity: VerificationIdentity;
}) {
  const { election, participant, identity } = args;
  if (!identity.target) return { ok: false as const };
  const code = generateOtp();
  const idHash = identifierHash(election.id, identity.target);
  const stats = await sentToday(identity.channel);
  if (remainingBudget(channelBudget(identity.channel), otpReservePct(), stats.sent, 'otp') <= 0) return { ok: false as const };
  const db = getDb();
  await db.update(membershipOtps).set({ consumedAt: new Date() }).where(and(
    eq(membershipOtps.electionId, election.id), eq(membershipOtps.membershipRecordId, identity.record.id),
    eq(membershipOtps.participant, participant), isNull(membershipOtps.consumedAt),
  ));
  await db.insert(membershipOtps).values({
    electionId: election.id, membershipRecordId: identity.record.id, participant,
    identifierHash: idHash, codeHash: otpHash(election.id, idHash, code),
    expiresAt: new Date(Date.now() + 10 * 60_000),
  });
  const sent = await sendMessage(identity.channel, {
    to: identity.target,
    fromName: election.brandingMode && election.brandingMode !== 'none' && election.brandingOrgName ? `${election.brandingOrgName.trim().slice(0, 70)} via Ballot Box` : undefined,
    subject: `Your verification code for ${election.title}`,
    text: `Your Ballot Box verification code is ${code}. It expires in 10 minutes. Do not share it.`,
    html: identity.channel === 'email' ? renderElectionEmailShell(`<p>Your Ballot Box verification code is <strong>${code}</strong>.</p><p>It expires in 10 minutes. Do not share it.</p>`, election) : undefined,
    templateKey: 'otp',
  });
  if (!sent.ok) {
    await db.update(membershipOtps).set({ consumedAt: new Date() }).where(and(
      eq(membershipOtps.electionId, election.id), eq(membershipOtps.membershipRecordId, identity.record.id),
      eq(membershipOtps.participant, participant), eq(membershipOtps.identifierHash, idHash), isNull(membershipOtps.consumedAt),
    ));
    return { ok: false as const };
  }
  await recordSent(identity.channel, true);
  return { ok: true as const, identifierHash: idHash, maskedPhone: maskPhone(identity.record.phone ?? identity.target) };
}

export async function consumeMembershipOtp(args: {
  electionId: string; membershipRecordId: string; participant: MembershipParticipant;
  target: string; code: string;
}): Promise<boolean> {
  const idHash = identifierHash(args.electionId, args.target);
  const [challenge] = await getDb().select().from(membershipOtps).where(and(
    eq(membershipOtps.electionId, args.electionId), eq(membershipOtps.membershipRecordId, args.membershipRecordId),
    eq(membershipOtps.participant, args.participant), eq(membershipOtps.identifierHash, idHash),
    isNull(membershipOtps.consumedAt), gt(membershipOtps.expiresAt, new Date()), sql`${membershipOtps.attempts} < 5`,
  )).orderBy(desc(membershipOtps.createdAt)).limit(1);
  if (!challenge) return false;
  const expected = otpHash(args.electionId, idHash, args.code);
  if (!safeEqual(expected, challenge.codeHash)) {
    await getDb().update(membershipOtps).set({ attempts: sql`${membershipOtps.attempts} + 1` })
      .where(and(eq(membershipOtps.id, challenge.id), isNull(membershipOtps.consumedAt), sql`${membershipOtps.attempts} < 5`));
    return false;
  }
  const used = await getDb().update(membershipOtps).set({ consumedAt: new Date() }).where(and(
    eq(membershipOtps.id, challenge.id), eq(membershipOtps.codeHash, expected), isNull(membershipOtps.consumedAt),
    gt(membershipOtps.expiresAt, new Date()), sql`${membershipOtps.attempts} < 5`,
  )).returning({ id: membershipOtps.id });
  return used.length === 1;
}

export async function eligibleForParticipant(election: Election, participant: MembershipParticipant, memberId: string): Promise<boolean> {
  const [record] = await getDb().select({ id: membershipRecords.id, updatedAt: membershipRecords.updatedAt, status: membershipRecords.status,
    memberRole: membershipRecords.memberRole, relationshipStatus: membershipRecords.relationshipStatus })
    .from(membershipRecords).where(and(eq(membershipRecords.id, memberId), eq(membershipRecords.electionId, election.id), eq(membershipRecords.status, 'active'))).limit(1);
  if (!record) return false;
  if (record.memberRole === 'spouse' && record.relationshipStatus !== 'approved') return false;
  if (participant === 'voter') {
    const [voter] = await getDb().select({ id: voters.id, hasVoted: voters.hasVoted })
      .from(voters).where(and(eq(voters.electionId, election.id), eq(voters.membershipRecordId, memberId))).limit(1);
    return !!voter && !voter.hasVoted;
  }
  return true;
}

export async function membershipRecordVersion(memberId: string, electionId: string): Promise<number | null> {
  const [record] = await getDb().select({ updatedAt: membershipRecords.updatedAt }).from(membershipRecords)
    .where(and(eq(membershipRecords.id, memberId), eq(membershipRecords.electionId, electionId), eq(membershipRecords.status, 'active'))).limit(1);
  return record ? record.updatedAt.getTime() : null;
}
