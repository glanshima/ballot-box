import { cookies } from 'next/headers';
import { randomBytes } from 'node:crypto';
import { requireSecret, signPayload, verifyPayload } from '@/lib/crypto';
import { membershipRecordVersion } from './verification';

export const MEMBERSHIP_SESSION_COOKIE = 'bb_membership';
export const MEMBERSHIP_SESSION_TTL_SECONDS = 30 * 60;
export type MembershipParticipant = 'voter' | 'nominator' | 'contestant';
export type MembershipSession = {
  purpose: 'membership-verified';
  electionId: string;
  membershipRecordId: string;
  participant: MembershipParticipant;
  recordVersion: number;
  exp: number;
  nonce: string;
};

export function makeMembershipSession(args: Omit<MembershipSession, 'purpose' | 'exp' | 'nonce'>, now = Date.now()) {
  return signPayload({
    ...args,
    purpose: 'membership-verified',
    exp: now + MEMBERSHIP_SESSION_TTL_SECONDS * 1000,
    nonce: randomBytes(12).toString('base64url'),
  }, requireSecret('CLAIM_SESSION_SECRET'));
}

export async function validateMembershipSessionToken(raw: string | undefined, electionId: string, participant: MembershipParticipant): Promise<MembershipSession | null> {
  if (!raw) return null;
  const session = verifyPayload<MembershipSession>(raw, requireSecret('CLAIM_SESSION_SECRET'));
  if (!session || session.purpose !== 'membership-verified' || session.electionId !== electionId || session.participant !== participant || session.exp <= Date.now()) return null;
  const version = await membershipRecordVersion(session.membershipRecordId, electionId);
  if (version == null || version !== session.recordVersion) return null;
  return session;
}

export async function readMembershipSession(electionId: string, participant: MembershipParticipant): Promise<MembershipSession | null> {
  const raw = (await cookies()).get(MEMBERSHIP_SESSION_COOKIE)?.value;
  return validateMembershipSessionToken(raw, electionId, participant);
}

export const membershipCookieHeader = (value: string) =>
  `${MEMBERSHIP_SESSION_COOKIE}=${value}; Path=/; HttpOnly; ${process.env.NODE_ENV === 'production' ? 'Secure; ' : ''}SameSite=Lax; Max-Age=${MEMBERSHIP_SESSION_TTL_SECONDS}`;

