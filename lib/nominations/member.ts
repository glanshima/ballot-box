import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { getDb, rowsOf } from '@/lib/db/client';
import { nominees, nominationAttachments, nominators, voters, membershipRecords, type NomineeStatus } from '@/lib/db/schema';
import { nomineeAcceptsNominators } from './rules';

export type AttachmentInput = {
  kind: 'membership_proof' | 'signature';
  contentType: string;
  dataBase64: string;
  size: number;
};

export type AddNominatorResult =
  | { ok: true; nomineeId: string; nominatorId: string; count: number; status: NomineeStatus }
  | { ok: false; reason: 'duplicate' | 'full' | 'closed' | 'member_limit' };

/** The verified member behind the session cookie, or null if the roll entry disappeared. */
export async function sessionVoter(electionId: string, voterId: string) {
  const [row] = await getDb()
    .select({ id: voters.id, email: voters.email, name: voters.name })
    .from(voters)
    .where(and(eq(voters.id, voterId), eq(voters.electionId, electionId)))
    .limit(1);
  return row ?? null;
}

export async function sessionMember(electionId: string, membershipRecordId: string) {
  const [row] = await getDb().select({ id: membershipRecords.id, email: membershipRecords.email, phone: membershipRecords.phone, name: membershipRecords.fullName, status: membershipRecords.status })
    .from(membershipRecords).where(and(eq(membershipRecords.id, membershipRecordId), eq(membershipRecords.electionId, electionId), eq(membershipRecords.status, 'active'))).limit(1);
  return row ?? null;
}

/**
 * Reuses an existing nominee row by its available contact address; creates it
 * otherwise. Names/phones of later nominators never overwrite the first entry.
 */
async function ensureNominee(args: {
  electionId: string;
  position: string | null;
  fullName: string;
  email: string | null;
  phone: string | null;
}): Promise<string> {
  const db = getDb();
  const scope = and(
    eq(nominees.electionId, args.electionId),
    args.position === null ? isNull(nominees.position) : eq(nominees.position, args.position),
  );
  const contactMatch = [
    args.email ? sql`lower(${nominees.email}) = ${args.email.trim().toLowerCase()}` : undefined,
    args.phone ? and(isNull(nominees.email), eq(nominees.phone, args.phone)) : undefined,
  ].filter((condition): condition is NonNullable<typeof condition> => condition !== undefined);
  const [existingBeforeInsert] = await db.select({ id: nominees.id }).from(nominees)
    .where(and(scope, or(...contactMatch)!)).limit(1);
  if (existingBeforeInsert) return existingBeforeInsert.id;

  const [created] = await db
    .insert(nominees)
    .values({
      electionId: args.electionId,
      position: args.position,
      fullName: args.fullName,
      email: args.email,
      phone: args.phone,
    })
    .onConflictDoNothing()
    .returning({ id: nominees.id });
  if (created) return created.id;

  const where = and(scope, or(...contactMatch)!);
  const [existing] = await db.select({ id: nominees.id }).from(nominees).where(where).limit(1);
  if (!existing) throw new Error('Could not create the nominee record.');
  return existing.id;
}

type AddRow = {
  nominee_id: string | null;
  prior_status: string | null;
  prior_count: number | string | null;
  member_count: number | string | null;
  nominator_id: string | null;
  bumped_id: string | null;
};

/**
 * Adds one verified nominator inside a single statement. The nominee row is
 * locked (`FOR UPDATE`) so parallel submissions serialize on the same person;
 * the unique (nominee, voter) constraint is the final duplicate guard.
 */
async function insertNominator(args: {
  nomineeId: string;
  electionId: string;
  voterId: string | null;
  membershipRecordId: string | null;
  voterName: string | null;
  voterEmail: string | null;
  min: number;
  max: number;
  maxCandidates: number | null;
}): Promise<AddRow> {
  const lockKey = `${args.electionId}:${args.membershipRecordId ?? args.voterId ?? ''}`;
  const res = await getDb().execute(sql`
    WITH member_lock AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
    ),
    target AS (
      SELECT n.id, n.status
      FROM nominees n
      CROSS JOIN member_lock
      WHERE n.id = ${args.nomineeId}::uuid
      FOR UPDATE
    ),
    cnt AS (
      SELECT count(*)::int AS n FROM nominators WHERE nominee_id = (SELECT id FROM target)
    ),
    member_cnt AS (
      SELECT count(DISTINCT n.nominee_id)::int AS n
      FROM nominators n LEFT JOIN voters v ON v.id = n.voter_id
      WHERE (${args.voterId}::uuid IS NOT NULL AND n.voter_id = ${args.voterId}::uuid)
         OR (${args.membershipRecordId}::uuid IS NOT NULL AND (n.membership_record_id = ${args.membershipRecordId}::uuid OR v.membership_record_id = ${args.membershipRecordId}::uuid))
    ),
    ins AS (
      INSERT INTO nominators (nominee_id, election_id, voter_id, membership_record_id, nominator_name, nominator_email)
      SELECT t.id, ${args.electionId}::uuid, ${args.voterId}::uuid, ${args.membershipRecordId}::uuid, ${args.voterName}::text, ${args.voterEmail}::text
      FROM target t, cnt, member_cnt
      WHERE t.status IN ('collecting', 'ready') AND cnt.n < ${args.max}::int
        AND (${args.maxCandidates}::int IS NULL OR member_cnt.n < ${args.maxCandidates}::int)
      ON CONFLICT DO NOTHING
      RETURNING id
    ),
    bumped AS (
      UPDATE nominees
      SET status = 'ready'
      WHERE id = (SELECT id FROM target)
        AND status = 'collecting'
        AND (SELECT n FROM cnt) + (SELECT count(*)::int FROM ins) >= ${args.min}::int
      RETURNING id
    )
    SELECT (SELECT id FROM target) AS nominee_id,
           (SELECT status FROM target) AS prior_status,
           (SELECT n FROM cnt) AS prior_count,
           (SELECT n FROM member_cnt) AS member_count,
           (SELECT id FROM ins) AS nominator_id,
           (SELECT id FROM bumped) AS bumped_id
  `);
  return (
    rowsOf<AddRow>(res)[0] ?? {
      nominee_id: null,
      prior_status: null,
      prior_count: null,
      member_count: null,
      nominator_id: null,
      bumped_id: null,
    }
  );
}

/**
 * Adds a member nomination and its optional private attachments. If storing the
 * attachments fails, the nominator row is removed again (attachments cascade)
 * and the nominee drops back to `collecting` when it no longer has enough.
 */
export async function addMemberNomination(
  args: {
    electionId: string;
    voterId: string | null;
    membershipRecordId?: string | null;
    voterName: string | null;
    voterEmail: string | null;
    position: string | null;
    fullName: string;
    email: string | null;
    phone: string | null;
    min: number;
    max: number;
    maxCandidates?: number | null;
  },
  attachments: AttachmentInput[],
): Promise<AddNominatorResult> {
  const nomineeId = await ensureNominee({
    electionId: args.electionId,
    position: args.position,
    fullName: args.fullName,
    email: args.email,
    phone: args.phone,
  });

  const row = await insertNominator({
    nomineeId,
    electionId: args.electionId,
    voterId: args.voterId,
    membershipRecordId: args.membershipRecordId ?? null,
    voterName: args.voterName,
    voterEmail: args.voterEmail,
    min: args.min,
    max: args.max,
    maxCandidates: args.maxCandidates ?? null,
  });

  const priorStatus = row.prior_status as NomineeStatus | null;
  if (!row.nominator_id) {
    if (!priorStatus || !nomineeAcceptsNominators(priorStatus)) return { ok: false, reason: 'closed' };
    if (Number(row.prior_count ?? 0) >= args.max) return { ok: false, reason: 'full' };
    if (args.maxCandidates != null && Number(row.member_count ?? 0) >= args.maxCandidates) return { ok: false, reason: 'member_limit' };
    return { ok: false, reason: 'duplicate' };
  }

  const db = getDb();
  try {
    if (attachments.length > 0) {
      await db.insert(nominationAttachments).values(
        attachments.map((a) => ({
          nominatorId: row.nominator_id!,
          kind: a.kind,
          contentType: a.contentType,
          dataBase64: a.dataBase64,
          size: a.size,
        })),
      );
    }
  } catch (err) {
    await db.delete(nominators).where(eq(nominators.id, row.nominator_id));
    await db.execute(sql`
      UPDATE nominees
      SET status = 'collecting'
      WHERE id = ${nomineeId}::uuid
        AND status = 'ready'
        AND (SELECT count(*) FROM nominators WHERE nominee_id = ${nomineeId}::uuid) < ${args.min}::int
    `);
    throw err;
  }

  const count = Number(row.prior_count ?? 0) + 1;
  const status: NomineeStatus = row.bumped_id ? 'ready' : (priorStatus ?? 'collecting');
  return { ok: true, nomineeId, nominatorId: row.nominator_id, count, status };
}
