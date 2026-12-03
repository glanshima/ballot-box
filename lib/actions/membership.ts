'use server';

import { and, asc, eq, inArray } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { electionMembershipRoleList, requireElectionMembershipRoleAction, requireElectionAction, requireSuperAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import {
  admins, eligibilityRules, electionAdmins, electionMembershipRoles, elections, membershipRecordRevisions,
  membershipRecords, voters, type ElectionMembershipRole,
} from '@/lib/db/schema';
import { assertDraft } from '@/lib/election-rules';
import { parseMembershipCsv } from '@/lib/csv';
import type { MembershipImportRow } from '@/lib/membership/identity';
import { decryptMembershipNumber, encryptMembershipNumber, membershipNumberHash, normalizeMembershipNumber } from '@/lib/membership/identity';
import { normalisePhone } from '@/lib/phone';
import { getEnv } from '@/lib/env';
import { isUuid } from '@/lib/db/queries';
import { z } from 'zod';
import { sql } from 'drizzle-orm';

const refresh = (id: string) => revalidatePath(`/admin/elections/${id}`, 'layout');
const managerRoles: ElectionMembershipRole[] = ['register_manager'];
const viewerRoles: ElectionMembershipRole[] = ['register_viewer', 'register_manager', 'register_exporter', 'correction_officer'];
const MAX_CSV_CHARS = 500_000;
const supportedMethods = ['legacy', 'email', 'phone', 'membership_number'] as const;

function contactRequirements(election: {
  voterVerificationMethod: string; nominatorVerificationMethod: string; contestantVerificationMethod: string;
}) {
  const methods = [election.voterVerificationMethod, election.nominatorVerificationMethod, election.contestantVerificationMethod];
  return {
    email: methods.includes('email'),
    phone: methods.some((m) => m === 'phone' || m === 'membership_number'),
  };
}

function parseNumber(raw: string, election: { membershipNumberFormat: 'numeric' | 'alphanumeric'; membershipNumberMaxLength: number }) {
  try { return normalizeMembershipNumber(raw, election.membershipNumberFormat, election.membershipNumberMaxLength); }
  catch (e) { throw new AppError(e instanceof Error ? e.message : 'Invalid membership number.'); }
}

function snapshot(record: {
  membershipNumberEnc: string; fullName: string; email: string | null; phone: string | null; status: 'active' | 'inactive' | 'suspended';
}) {
  return { ...record };
}

async function existingNumberHashes(electionId: string) {
  const rows = await getDb().select({ hash: membershipRecords.membershipNumberHash }).from(membershipRecords).where(eq(membershipRecords.electionId, electionId));
  return new Set(rows.map((r) => r.hash));
}

function importOptions(election: typeof elections.$inferSelect, existing: Set<string>) {
  const required = contactRequirements(election);
  return {
    existing,
    format: election.membershipNumberFormat,
    maxLength: election.membershipNumberMaxLength,
    requireEmail: required.email,
    requirePhone: required.phone,
    defaultCode: getEnv().DEFAULT_COUNTRY_CALLING_CODE,
  };
}

export type MembershipPreview =
  | { ok: true; rows: MembershipImportRow[]; counts: Record<MembershipImportRow['status'], number> }
  | { ok: false; error: string };

export async function previewMemberships(electionId: string, csv: string): Promise<MembershipPreview> {
  try {
    const { election } = await requireElectionMembershipRoleAction(electionId, managerRoles);
    assertDraft(election);
    if (csv.length > MAX_CSV_CHARS) throw new AppError('File too large.');
    const rows = parseMembershipCsv(csv, importOptions(election, await existingNumberHashes(electionId)));
    const counts = { valid: 0, invalid: 0, duplicate: 0, existing: 0 };
    for (const row of rows) counts[row.status]++;
    return { ok: true, rows, counts };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not preview this file.' };
  }
}

export async function importMemberships(electionId: string, csv: string): Promise<{ ok: boolean; message: string }> {
  const result = await run(async () => {
    const { user, election } = await requireElectionMembershipRoleAction(electionId, managerRoles);
    assertDraft(election);
    if (csv.length > MAX_CSV_CHARS) throw new AppError('File too large.');
    const rows = parseMembershipCsv(csv, importOptions(election, await existingNumberHashes(electionId)));
    if (!rows.length) throw new AppError('The file has no member records.');
    const rejected = rows.filter((row) => row.status !== 'valid');
    if (rejected.length) throw new AppError('Resolve or remove every duplicate, existing, or invalid row, then preview the corrected file again.');

    const db = getDb();
    const ids = rows.map(() => crypto.randomUUID());
    const records = rows.map((row, i) => {
      const number = parseNumber(row.membershipNumber!, election);
      const hash = membershipNumberHash(electionId, number, election.membershipNumberFormat);
      return {
        id: ids[i]!, electionId, membershipNumberEnc: encryptMembershipNumber(number), membershipNumberHash: hash,
        fullName: row.fullName!, email: row.email, phone: row.phone, status: 'active' as const,
        importSource: 'csv' as const, createdBy: user.id,
      };
    });
    try {
      await db.batch([
        db.insert(membershipRecords).values(records),
        db.insert(membershipRecordRevisions).values(records.map((record) => ({
          electionId, membershipRecordId: record.id, actorId: user.id, action: 'created' as const,
          afterData: snapshot(record),
        }))),
      ]);
    } catch {
      throw new AppError('A membership number conflicted while importing. No rows were imported; refresh the preview and resolve the conflict.');
    }
    await logAudit({ actor: user.email, action: 'membership.import', electionId, meta: { count: records.length } });
    refresh(electionId);
    return `Imported ${records.length} membership record(s).`;
  });
  return { ok: !!result?.ok, message: result?.ok ? (result.message ?? 'Imported.') : (result?.error ?? 'Import failed.') };
}

function memberValues(fd: FormData, election: typeof elections.$inferSelect, defaultCode?: string) {
  const membershipNumber = parseNumber(getStr(fd, 'membershipNumber') ?? '', election);
  const fullName = getStr(fd, 'fullName');
  if (!fullName || fullName.length > 200) throw new AppError('Enter a full name (maximum 200 characters).');
  const email = getStr(fd, 'email')?.toLowerCase() ?? null;
  if (email && !z.string().email().max(254).safeParse(email).success) throw new AppError('Enter a valid email address.');
  const phoneRaw = getStr(fd, 'phone');
  const phoneResult = phoneRaw ? normalisePhone(phoneRaw, defaultCode) : null;
  if (phoneResult && !phoneResult.ok) throw new AppError(phoneResult.error);
  const phone = phoneResult?.ok ? phoneResult.e164 : null;
  const required = contactRequirements(election);
  if (required.email && !email) throw new AppError('Email is required by this election’s verification settings.');
  if (required.phone && !phone) throw new AppError('Phone is required by this election’s verification settings.');
  const status = getStr(fd, 'status') ?? 'active';
  if (!['active', 'inactive', 'suspended'].includes(status)) throw new AppError('Invalid membership status.');
  return { membershipNumber, fullName, email, phone, status: status as 'active' | 'inactive' | 'suspended' };
}

export async function addMembershipRecord(electionId: string, _prev: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionMembershipRoleAction(electionId, managerRoles);
    assertDraft(election);
    const value = memberValues(fd, election, getEnv().DEFAULT_COUNTRY_CALLING_CODE);
    const id = crypto.randomUUID();
    const record = {
      id, electionId, membershipNumberEnc: encryptMembershipNumber(value.membershipNumber),
      membershipNumberHash: membershipNumberHash(electionId, value.membershipNumber, election.membershipNumberFormat),
      fullName: value.fullName, email: value.email, phone: value.phone, status: value.status,
      importSource: 'manual' as const, createdBy: user.id,
    };
    try {
      await getDb().batch([
        getDb().insert(membershipRecords).values(record),
        getDb().insert(membershipRecordRevisions).values({ electionId, membershipRecordId: id, actorId: user.id, action: 'created', afterData: snapshot(record) }),
      ]);
    } catch {
      throw new AppError('That membership number is already in this election’s register.');
    }
    await logAudit({ actor: user.email, action: 'membership.add', electionId, meta: { memberId: id } });
    refresh(electionId);
    return 'Member added to the register.';
  });
}

export async function updateMembershipRecord(electionId: string, recordId: string, _prev: ActionState, fd: FormData) {
  return run(async () => {
    if (!isUuid(recordId)) throw new AppError('Membership record not found.');
    const { user, election, roles } = await requireElectionMembershipRoleAction(electionId, ['register_manager', 'correction_officer']);
    const draft = election.status === 'draft';
    if (draft && !roles.includes('register_manager') && user.role !== 'super_admin') throw new AppError('You do not have permission to edit the register.');
    if (!draft && !roles.includes('correction_officer') && user.role !== 'super_admin') throw new AppError('You do not have permission to make an exceptional correction.');
    const reason = getStr(fd, 'reason');
    if (!draft && (!reason || reason.length < 5)) throw new AppError('A correction reason is required (at least 5 characters).');
    const value = memberValues(fd, election, getEnv().DEFAULT_COUNTRY_CALLING_CODE);
    const db = getDb();
    const [before] = await db.select().from(membershipRecords).where(and(eq(membershipRecords.id, recordId), eq(membershipRecords.electionId, electionId))).limit(1);
    if (!before) throw new AppError('Membership record not found.');
    const after = {
      membershipNumberEnc: encryptMembershipNumber(value.membershipNumber),
      membershipNumberHash: membershipNumberHash(electionId, value.membershipNumber, election.membershipNumberFormat),
      fullName: value.fullName, email: value.email, phone: value.phone, status: value.status,
      updatedAt: new Date(),
    };
    const action = draft ? (before.status === value.status ? 'updated' as const : 'status_changed' as const) : 'corrected' as const;
    try {
      await db.batch([
        db.update(membershipRecords).set(after).where(and(eq(membershipRecords.id, recordId), eq(membershipRecords.electionId, electionId))),
        db.insert(membershipRecordRevisions).values({
          electionId, membershipRecordId: recordId, actorId: user.id, action, reason: draft ? null : reason,
          beforeData: snapshot(before), afterData: snapshot({ ...before, ...after }),
        }),
      ]);
    } catch {
      throw new AppError('The correction conflicts with another membership number. No changes were saved.');
    }
    await logAudit({ actor: user.email, action: draft ? 'membership.update' : 'membership.correct', electionId, meta: { memberId: recordId, reason: draft ? undefined : reason } });
    refresh(electionId);
    return draft ? 'Membership record updated.' : 'Correction saved and recorded.';
  });
}

export async function saveMembershipSettings(electionId: string, _prev: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionMembershipRoleAction(electionId, ['eligibility_manager']);
    assertDraft(election);
    const method = (key: string) => {
      const v = getStr(fd, key) ?? 'legacy';
      if (!supportedMethods.includes(v as (typeof supportedMethods)[number])) throw new AppError('Choose a supported verification method.');
      return v as (typeof supportedMethods)[number];
    };
    const voterVerificationMethod = method('voterVerificationMethod');
    const nominatorVerificationMethod = method('nominatorVerificationMethod');
    const contestantVerificationMethod = method('contestantVerificationMethod');
    const membershipPhoneCheck = getStr(fd, 'membershipPhoneCheck') === 'match' ? 'match' : 'otp';
    const membershipNumberFormat = getStr(fd, 'membershipNumberFormat') === 'numeric' ? 'numeric' : 'alphanumeric';
    const membershipNumberMaxLength = Number(getStr(fd, 'membershipNumberMaxLength'));
    if (!Number.isInteger(membershipNumberMaxLength) || membershipNumberMaxLength < 1 || membershipNumberMaxLength > 64) {
      throw new AppError('Maximum membership number length must be between 1 and 64.');
    }
    const contestantEligibility = getStr(fd, 'contestantEligibility');
    if (!['legacy', 'members_only', 'members_or_external'].includes(contestantEligibility ?? '')) throw new AppError('Choose a contestant eligibility policy.');
    const capRaw = getStr(fd, 'maxCandidatesPerNominator');
    const maxCandidatesPerNominator = capRaw ? Number(capRaw) : null;
    if (maxCandidatesPerNominator !== null && (!Number.isInteger(maxCandidatesPerNominator) || maxCandidatesPerNominator < 1 || maxCandidatesPerNominator > 100)) {
      throw new AppError('Maximum candidates per nominator must be between 1 and 100, or blank for unlimited.');
    }
    const criteria = (getStr(fd, 'eligibilityCriteria') ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (criteria.length > 20 || criteria.some((s) => s.length > 300)) throw new AppError('Use at most 20 eligibility rules, each up to 300 characters.');
    const db = getDb();
    const register = await db.select({ number: membershipRecords.membershipNumberEnc, email: membershipRecords.email, phone: membershipRecords.phone })
      .from(membershipRecords).where(eq(membershipRecords.electionId, electionId));
    if (register.length && membershipNumberFormat !== election.membershipNumberFormat) {
      throw new AppError('Membership number format cannot change after records have been added.');
    }
    if (register.some((r) => decryptMembershipNumber(r.number).length > membershipNumberMaxLength)) {
      throw new AppError('Maximum length cannot be shorter than a number already in the register.');
    }
    const requirements = contactRequirements({ voterVerificationMethod, nominatorVerificationMethod, contestantVerificationMethod });
    if (requirements.email && register.some((r) => !r.email)) throw new AppError('Add an email address to every member before enabling email verification.');
    if (requirements.phone && register.some((r) => !r.phone)) throw new AppError('Add a phone number to every member before enabling phone or membership-number verification.');
    if (contestantEligibility !== 'legacy' && contestantVerificationMethod === 'legacy') {
      throw new AppError('Configure contestant verification before enabling a new contestant eligibility policy.');
    }
    if (contestantEligibility === 'legacy' && contestantVerificationMethod !== 'legacy') {
      throw new AppError('Choose a contestant eligibility policy before enabling register-based contestant verification.');
    }
    const ruleIds = criteria.map(() => crypto.randomUUID());
    await db.batch([
      db.update(elections).set({ voterVerificationMethod, nominatorVerificationMethod, contestantVerificationMethod,
        membershipPhoneCheck, membershipNumberFormat, membershipNumberMaxLength,
        contestantEligibility: contestantEligibility as 'legacy' | 'members_only' | 'members_or_external',
        maxCandidatesPerNominator,
      }).where(eq(elections.id, electionId)),
      db.delete(eligibilityRules).where(eq(eligibilityRules.electionId, electionId)),
      ...(criteria.length ? [db.insert(eligibilityRules).values(criteria.map((label, i) => ({
        id: ruleIds[i]!, electionId, label, appliesTo: 'all' as const, required: true, sortOrder: i,
      })))] : []),
    ]);
    await logAudit({ actor: user.email, action: 'membership.settings', electionId, meta: {
      voterVerificationMethod, nominatorVerificationMethod, contestantVerificationMethod,
      membershipPhoneCheck, membershipNumberFormat, membershipNumberMaxLength,
      contestantEligibility, maxCandidatesPerNominator, criteriaCount: criteria.length,
    } });
    refresh(electionId);
    return 'Membership and eligibility settings saved.';
  });
}

export async function assignMembershipRoles(electionId: string, _prev: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const { election } = await requireElectionAction(electionId);
    const adminId = getStr(fd, 'adminId') ?? '';
    if (!isUuid(adminId)) throw new AppError('Choose an assigned assistant election manager.');
    const assigned = await getDb().select({ id: electionAdmins.adminId }).from(electionAdmins).where(and(eq(electionAdmins.electionId, electionId), eq(electionAdmins.adminId, adminId))).limit(1);
    if (!assigned.length) throw new AppError('The manager must be assigned to this election first.');
    const allRoles: ElectionMembershipRole[] = ['register_viewer', 'register_manager', 'register_exporter', 'eligibility_manager', 'correction_officer'];
    const requested = fd.getAll('roles').filter((x): x is ElectionMembershipRole => typeof x === 'string' && allRoles.includes(x as ElectionMembershipRole));
    const uniqueRoles = [...new Set(requested)];
    const db = getDb();
    await db.batch([
      db.delete(electionMembershipRoles).where(and(eq(electionMembershipRoles.electionId, electionId), eq(electionMembershipRoles.adminId, adminId))),
      ...(uniqueRoles.length ? [db.insert(electionMembershipRoles).values(uniqueRoles.map((role) => ({ electionId, adminId, role, assignedBy: user.id })))] : []),
    ]);
    await logAudit({ actor: user.email, action: 'membership.roles.assign', electionId, meta: { adminId, roles: uniqueRoles } });
    refresh(electionId);
    return uniqueRoles.length ? 'Membership roles updated.' : 'Membership roles removed.';
  });
}

export async function linkVoterToMembership(electionId: string, _prev: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionMembershipRoleAction(electionId, managerRoles);
    assertDraft(election);
    const memberId = getStr(fd, 'membershipRecordId') ?? '';
    const voterId = getStr(fd, 'voterId') ?? '';
    if (!isUuid(memberId) || !isUuid(voterId)) throw new AppError('Choose a member and voter.');
    const db = getDb();
    const [member] = await db.select({ id: membershipRecords.id }).from(membershipRecords)
      .where(and(eq(membershipRecords.id, memberId), eq(membershipRecords.electionId, electionId), eq(membershipRecords.status, 'active'))).limit(1);
    const [voter] = await db.select({ id: voters.id, membershipRecordId: voters.membershipRecordId }).from(voters)
      .where(and(eq(voters.id, voterId), eq(voters.electionId, electionId))).limit(1);
    if (!member || !voter) throw new AppError('Member or voter not found in this election.');
    if (voter.membershipRecordId && voter.membershipRecordId !== memberId) throw new AppError('This voter is already linked to another member.');
    try {
      await db.update(voters).set({ membershipRecordId: memberId }).where(and(eq(voters.id, voterId), eq(voters.electionId, electionId)));
    } catch {
      throw new AppError('This membership record is already linked to another voter.');
    }
    await logAudit({ actor: user.email, action: 'membership.link_voter', electionId, meta: { memberId, voterId } });
    refresh(electionId);
    return 'Voter linked to the membership record.';
  });
}

export async function membershipRowsForAdmin(electionId: string, query = '') {
  const { user } = await requireElectionAction(electionId);
  const roles = await electionMembershipRoleList(user, electionId);
  if (!roles.some((r) => viewerRoles.includes(r))) throw new AppError('You do not have permission for the membership register.');
  const db = getDb();
  const rows = await db.select().from(membershipRecords).where(eq(membershipRecords.electionId, electionId)).orderBy(asc(membershipRecords.fullName)).limit(1000);
  const q = query.trim().toLowerCase();
  return rows.filter((r) => !q || r.fullName.toLowerCase().includes(q) || r.email?.toLowerCase().includes(q) || r.phone?.includes(q) || decryptMembershipNumber(r.membershipNumberEnc).toLowerCase().includes(q))
    .map((r) => ({ id: r.id, electionId: r.electionId, membershipNumber: decryptMembershipNumber(r.membershipNumberEnc), fullName: r.fullName,
      email: r.email, phone: r.phone, status: r.status, importSource: r.importSource, createdAt: r.createdAt, updatedAt: r.updatedAt }));
}

export async function exportMembershipRows(electionId: string) {
  const { user } = await requireElectionAction(electionId);
  const roles = await electionMembershipRoleList(user, electionId);
  if (!roles.includes('register_exporter')) throw new AppError('You do not have permission to export the register.');
  return getDb().select().from(membershipRecords).where(eq(membershipRecords.electionId, electionId)).orderBy(asc(membershipRecords.fullName));
}

export async function membershipAdminOptions(electionId: string) {
  const { user } = await requireElectionAction(electionId);
  if (user.role !== 'super_admin') return [];
  const db = getDb();
  return db.select({ id: admins.id, name: admins.name, email: admins.email, roles: electionMembershipRoles.role })
    .from(electionAdmins).innerJoin(admins, eq(admins.id, electionAdmins.adminId))
    .leftJoin(electionMembershipRoles, and(eq(electionMembershipRoles.electionId, electionAdmins.electionId), eq(electionMembershipRoles.adminId, electionAdmins.adminId)))
    .where(eq(electionAdmins.electionId, electionId));
}

export async function membershipRolesForAdmin(electionId: string, adminId: string) {
  if (!isUuid(adminId)) return [] as ElectionMembershipRole[];
  return getDb().select({ role: electionMembershipRoles.role }).from(electionMembershipRoles)
    .where(and(eq(electionMembershipRoles.electionId, electionId), eq(electionMembershipRoles.adminId, adminId)))
    .then((rows) => rows.map((r) => r.role));
}

