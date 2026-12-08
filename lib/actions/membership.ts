'use server';

import { and, asc, eq, inArray, or } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { electionMembershipRoleList, requireElectionMembershipRoleAction, requireElectionAction, requireSuperAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import {
  admins, eligibilityRules, electionAdmins, electionMembershipRoles, elections, membershipRecordRevisions,
  membershipRecords, membershipRelationshipEvidence, voters, type ElectionMembershipRole,
} from '@/lib/db/schema';
import { assertDraft } from '@/lib/election-rules';
import { parseMembershipCsv } from '@/lib/csv';
import type { MembershipImportRow } from '@/lib/membership/identity';
import { encryptMembershipNumber, membershipNumberHash, membershipNumberKey, normalizeMembershipNumber, tryDecryptMembershipNumber } from '@/lib/membership/identity';
import { normalisePhone } from '@/lib/phone';
import { getEnv } from '@/lib/env';
import { isUuid } from '@/lib/db/queries';
import { z } from 'zod';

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
  memberRole?: 'member' | 'spouse'; spouseOfId?: string | null; relationshipStatus?: 'none' | 'pending' | 'approved' | 'rejected';
}) {
  return { ...record, memberRole: record.memberRole ?? 'member', spouseOfId: record.spouseOfId ?? null, relationshipStatus: record.relationshipStatus ?? 'none' };
}

async function ensureContactsAvailable(electionId: string, email: string | null, phone: string | null, exceptId?: string) {
  const rows = await getDb().select({ id: membershipRecords.id, email: membershipRecords.email, phone: membershipRecords.phone })
    .from(membershipRecords).where(eq(membershipRecords.electionId, electionId));
  if (rows.some((row) => row.id !== exceptId && ((email && row.email?.trim().toLowerCase() === email)
    || (phone && row.phone === phone)))) throw new AppError('That email or phone number is already used by another person in this election register.');
}

async function existingMembershipState(electionId: string, format: 'numeric' | 'alphanumeric') {
  const rows = await getDb().select({ number: membershipRecords.membershipNumberEnc, id: membershipRecords.id, role: membershipRecords.memberRole,
    email: membershipRecords.email, phone: membershipRecords.phone }).from(membershipRecords).where(eq(membershipRecords.electionId, electionId));
  const groups = new Map<string, { memberId?: string; hasMember: boolean; hasSpouse: boolean }>();
  for (const row of rows) {
    const number = tryDecryptMembershipNumber(row.number);
    if (number === null) throw new AppError('A stored membership number cannot be decrypted. Restore the original encryption key before importing or adding a spouse.');
    const key = membershipNumberKey(number, format);
    const group = groups.get(key) ?? { hasMember: false, hasSpouse: false };
    if (row.role === 'member') { group.hasMember = true; group.memberId = row.id; } else group.hasSpouse = true;
    groups.set(key, group);
  }
  return { groups, numbers: new Set(groups.keys()), contacts: new Set(rows.flatMap((r) => [r.email && `email:${r.email.trim().toLowerCase()}`, r.phone && `phone:${r.phone}`]).filter((v): v is string => !!v)) };
}

function importOptions(election: typeof elections.$inferSelect, state: Awaited<ReturnType<typeof existingMembershipState>>, selectedCode?: string) {
  const required = contactRequirements(election);
  return {
    existing: state.numbers,
    existingGroups: state.groups,
    existingContacts: state.contacts,
    sharedEnabled: election.sharedMembershipIdsEnabled,
    relationshipMode: election.sharedMembershipVerificationMode,
    format: election.membershipNumberFormat,
    maxLength: election.membershipNumberMaxLength,
    requireEmail: required.email,
    requirePhone: required.phone,
    defaultCode: selectedCode ?? getEnv().DEFAULT_COUNTRY_CALLING_CODE,
  };
}

function csvCallingCode(value?: string) {
  const code = (value ?? getEnv().DEFAULT_COUNTRY_CALLING_CODE ?? '').replace(/\D/g, '');
  if (code.length > 3) throw new AppError('Select a valid default country calling code for phone numbers in the CSV.');
  return code || undefined;
}

export type MembershipPreview =
  | { ok: true; rows: MembershipImportRow[]; counts: Record<MembershipImportRow['status'], number>; pendingSpouse: number }
  | { ok: false; error: string };

export async function previewMemberships(electionId: string, csv: string, countryCode?: string): Promise<MembershipPreview> {
  try {
    const { election } = await requireElectionMembershipRoleAction(electionId, managerRoles);
    assertDraft(election);
    if (csv.length > MAX_CSV_CHARS) throw new AppError('File too large.');
    const rows = parseMembershipCsv(csv, importOptions(election, await existingMembershipState(electionId, election.membershipNumberFormat), csvCallingCode(countryCode)));
    const counts = { valid: 0, invalid: 0, duplicate: 0, existing: 0 };
    for (const row of rows) counts[row.status]++;
    return { ok: true, rows, counts, pendingSpouse: rows.filter((row) => row.status === 'valid' && row.relationshipPending).length };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not preview this file.' };
  }
}

export async function importMemberships(electionId: string, csv: string, countryCode?: string): Promise<{ ok: boolean; message: string }> {
  const result = await run(async () => {
    const { user, election } = await requireElectionMembershipRoleAction(electionId, managerRoles);
    assertDraft(election);
    if (csv.length > MAX_CSV_CHARS) throw new AppError('File too large.');
    const state = await existingMembershipState(electionId, election.membershipNumberFormat);
    const rows = parseMembershipCsv(csv, importOptions(election, state, csvCallingCode(countryCode)));
    if (!rows.length) throw new AppError('The file has no member records.');
    const rejected = rows.filter((row) => row.status !== 'valid');
    if (rejected.length) throw new AppError('Resolve or remove every duplicate, existing, or invalid row, then preview the corrected file again.');

    const db = getDb();
    const ids = rows.map(() => crypto.randomUUID());
    const primaryIds = new Map<string, string>();
    rows.forEach((row, i) => { if (row.memberRole === 'member') primaryIds.set(membershipNumberHash(electionId, parseNumber(row.membershipNumber!, election), election.membershipNumberFormat), ids[i]!); });
    const records = rows.map((row, i) => {
      const number = parseNumber(row.membershipNumber!, election);
      const hash = membershipNumberHash(electionId, number, election.membershipNumberFormat);
      const existingGroup = state.groups.get(membershipNumberKey(number, election.membershipNumberFormat));
      const spouseOfId = row.memberRole === 'spouse' ? primaryIds.get(hash) ?? existingGroup?.memberId : null;
      if (row.memberRole === 'spouse' && !spouseOfId) throw new AppError('Could not resolve the primary Member for this Spouse row.');
      return {
        id: ids[i]!, electionId, membershipNumberEnc: encryptMembershipNumber(number), membershipNumberHash: hash,
        memberRole: row.memberRole, spouseOfId: spouseOfId ?? null,
        relationshipStatus: row.memberRole === 'member' ? 'none' as const : election.sharedMembershipVerificationMode === 'relaxed' ? 'approved' as const : 'pending' as const,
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
      throw new AppError('A membership number, email, or phone conflicted while importing. No rows were imported; refresh the preview and resolve the conflict.');
    }
    const batchId = crypto.randomUUID();
    await logAudit({ actor: user.email, action: 'membership.import', electionId, meta: {
      batchId, count: records.length, spouses: records.filter((r) => r.memberRole === 'spouse').length,
      relationshipMode: election.sharedMembershipVerificationMode,
      rowOutcomes: records.map((record, index) => ({ line: rows[index]!.line, memberId: record.id, role: record.memberRole, relationshipStatus: record.relationshipStatus, outcome: 'imported' })),
    } });
    refresh(electionId);
    const pending = records.filter((r) => r.relationshipStatus === 'pending').length;
    return `Imported ${records.length} membership record(s).${pending ? ` ${pending} Spouse record(s) are pending marriage-evidence review and cannot vote yet.` : ''}`;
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
    await ensureContactsAvailable(electionId, value.email, value.phone);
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
      throw new AppError('The membership number or contact details are already used in this election register.');
    }
    await logAudit({ actor: user.email, action: 'membership.add', electionId, meta: { memberId: id } });
    refresh(electionId);
    return 'Member added to the register.';
  });
}

export async function addSpouseMembershipRecord(electionId: string, _prev: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionMembershipRoleAction(electionId, managerRoles);
    assertDraft(election);
    if (!election.sharedMembershipIdsEnabled) throw new AppError('Enable shared membership IDs in the election register settings first.');
    const primaryId = getStr(fd, 'primaryMemberId') ?? '';
    if (!isUuid(primaryId)) throw new AppError('Select a primary Member.');
    const db = getDb();
    const [primary] = await db.select().from(membershipRecords).where(and(eq(membershipRecords.id, primaryId), eq(membershipRecords.electionId, electionId), eq(membershipRecords.memberRole, 'member'))).limit(1);
    if (!primary) throw new AppError('The selected primary Member was not found.');
    const value = memberValues(fd, election, getEnv().DEFAULT_COUNTRY_CALLING_CODE);
    const hash = membershipNumberHash(electionId, value.membershipNumber, election.membershipNumberFormat);
    if (hash !== primary.membershipNumberHash) throw new AppError('The spouse must use the same membership number as the selected Member.');
    if (!value.email || !value.phone) throw new AppError('Each spouse needs their own email address and phone number. Neither contact can be shared.');
    await ensureContactsAvailable(electionId, value.email, value.phone);
    const id = crypto.randomUUID();
    const relationshipStatus = election.sharedMembershipVerificationMode === 'relaxed' ? 'approved' as const : 'pending' as const;
    const record = {
      id, electionId, membershipNumberEnc: encryptMembershipNumber(value.membershipNumber), membershipNumberHash: hash,
      memberRole: 'spouse' as const, spouseOfId: primary.id, relationshipStatus,
      fullName: value.fullName, email: value.email, phone: value.phone, status: value.status,
      importSource: 'manual' as const, createdBy: user.id,
    };
    try {
      await db.batch([
        db.insert(membershipRecords).values(record),
        db.insert(membershipRecordRevisions).values({ electionId, membershipRecordId: id, actorId: user.id, action: 'created', afterData: snapshot(record) }),
      ]);
    } catch {
      throw new AppError('Could not create this spouse record. Check for a duplicate membership ID, contact detail, or existing spouse.');
    }
    await logAudit({ actor: user.email, action: 'membership.spouse.add', electionId, meta: { memberId: id, primaryMemberId: primary.id, verificationMode: election.sharedMembershipVerificationMode, relationshipStatus } });
    refresh(electionId);
    return relationshipStatus === 'pending' ? 'Spouse added as pending. They cannot vote until marriage evidence is approved.' : 'Spouse added under Relaxed mode. The legal-marriage declaration is recorded without documentary verification.';
  });
}

export async function reviewSpouseEvidence(electionId: string, _prev: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionMembershipRoleAction(electionId, managerRoles);
    assertDraft(election);
    if (election.sharedMembershipVerificationMode !== 'strict') throw new AppError('Strict verification is not selected for this election.');
    const evidenceId = getStr(fd, 'evidenceId') ?? '';
    const decision = getStr(fd, 'decision');
    const note = getStr(fd, 'reviewNote')?.slice(0, 1000) ?? null;
    if (!isUuid(evidenceId) || !['approved', 'rejected'].includes(decision ?? '')) throw new AppError('Choose an evidence review decision.');
    if (decision === 'rejected' && (!note || note.trim().length < 5)) throw new AppError('Give a rejection reason of at least five characters.');
    const db = getDb();
    const [evidence] = await db.select().from(membershipRelationshipEvidence).where(and(eq(membershipRelationshipEvidence.id, evidenceId), eq(membershipRelationshipEvidence.electionId, electionId), eq(membershipRelationshipEvidence.reviewStatus, 'pending'))).limit(1);
    if (!evidence) throw new AppError('Pending evidence not found. Refresh and try again.');
    if (evidence.uploadedBy === user.id) throw new AppError('For separation of duties, another assigned register manager must review this evidence.');
    const status = decision as 'approved' | 'rejected';
    await db.batch([
      db.update(membershipRelationshipEvidence).set({ reviewStatus: status, reviewedBy: user.id, reviewNote: note, reviewedAt: new Date() }).where(eq(membershipRelationshipEvidence.id, evidenceId)),
      db.update(membershipRecords).set({ relationshipStatus: status, updatedAt: new Date() }).where(and(eq(membershipRecords.id, evidence.spouseRecordId), eq(membershipRecords.electionId, electionId), eq(membershipRecords.memberRole, 'spouse'))),
    ]);
    await logAudit({ actor: user.email, action: `membership.spouse.evidence.${status}`, electionId, meta: { evidenceId, memberId: evidence.spouseRecordId } });
    refresh(electionId);
    return status === 'approved' ? 'Marriage evidence approved. The spouse can now be considered for voter eligibility.' : 'Marriage evidence rejected. The spouse remains ineligible until corrected evidence is reviewed.';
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
    const newHash = membershipNumberHash(electionId, value.membershipNumber, election.membershipNumberFormat);
    const [linkedSpouse] = before.memberRole === 'member' ? await db.select({ id: membershipRecords.id }).from(membershipRecords)
      .where(and(eq(membershipRecords.electionId, electionId), eq(membershipRecords.spouseOfId, recordId))).limit(1) : [];
    if (before.memberRole === 'spouse' || linkedSpouse) {
      if (newHash !== before.membershipNumberHash) throw new AppError('A shared membership number cannot be changed while the spouse relationship exists.');
      if (!draft) throw new AppError('Shared membership relationships are frozen after launch; exceptional edits are not available for these records.');
    }
    await ensureContactsAvailable(electionId, value.email, value.phone, recordId);
    const after = {
      membershipNumberEnc: encryptMembershipNumber(value.membershipNumber),
      membershipNumberHash: newHash,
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
      throw new AppError('The correction conflicts with another membership ID or contact detail. No changes were saved.');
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
    const sharedMembershipIdsEnabled = getStr(fd, 'sharedMembershipIdsEnabled') === 'on';
    const sharedMembershipVerificationMode = getStr(fd, 'sharedMembershipVerificationMode') === 'relaxed' ? 'relaxed' : 'strict';
    const register = await db.select({ number: membershipRecords.membershipNumberEnc, email: membershipRecords.email, phone: membershipRecords.phone })
      .from(membershipRecords).where(eq(membershipRecords.electionId, electionId));
    if (register.length && (sharedMembershipIdsEnabled !== election.sharedMembershipIdsEnabled || sharedMembershipVerificationMode !== election.sharedMembershipVerificationMode)) {
      throw new AppError('Select shared-membership settings before importing or adding register records. Create a new election to change this policy after registration begins.');
    }
    if (sharedMembershipIdsEnabled && voterVerificationMethod !== 'membership_number') {
      throw new AppError('When shared membership IDs are enabled, voters must verify with membership number and their own registered phone so each spouse resolves to an independent voter record.');
    }
    if (register.length && membershipNumberFormat !== election.membershipNumberFormat) {
      throw new AppError('Membership number format cannot change after records have been added.');
    }
    const existingNumbers = register.map((record) => tryDecryptMembershipNumber(record.number));
    if (existingNumbers.some((number) => number === null)) {
      throw new AppError('Some stored membership numbers cannot be decrypted with the configured encryption keys. Restore the key used to encrypt those records before changing the maximum length.');
    }
    if (existingNumbers.some((number) => number!.length > membershipNumberMaxLength)) {
      throw new AppError('Maximum length cannot be shorter than a number already in the register.');
    }
    const requirements = contactRequirements({ voterVerificationMethod, nominatorVerificationMethod, contestantVerificationMethod });
    if (requirements.email && register.some((r) => !r.email)) throw new AppError('Add an email address to every member before enabling email verification.');
    if (requirements.phone && register.some((r) => !r.phone)) throw new AppError('Add a phone number to every member before enabling phone or membership-number verification.');
    if (contestantEligibility !== 'legacy' && contestantVerificationMethod === 'legacy') {
      throw new AppError('Configure contestant verification before enabling a new contestant eligibility policy.');
    }
    if (contestantEligibility === 'members_only' && contestantVerificationMethod !== 'membership_number') {
      throw new AppError('Members-only candidates must verify their membership number. Choose “Membership number + registered phone” for contestant verification.');
    }
    if (contestantEligibility === 'legacy' && contestantVerificationMethod !== 'legacy') {
      throw new AppError('Choose a contestant eligibility policy before enabling register-based contestant verification.');
    }
    const ruleIds = criteria.map(() => crypto.randomUUID());
    await db.batch([
      db.update(elections).set({ voterVerificationMethod, nominatorVerificationMethod, contestantVerificationMethod,
        membershipPhoneCheck, membershipNumberFormat, membershipNumberMaxLength,
        sharedMembershipIdsEnabled, sharedMembershipVerificationMode,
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
      sharedMembershipIdsEnabled, sharedMembershipVerificationMode,
      contestantEligibility, maxCandidatesPerNominator, criteriaCount: criteria.length,
    } });
    refresh(electionId);
    return 'Membership and eligibility settings saved.';
  });
}

export async function assignMembershipRoles(electionId: string, _prev: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    await requireElectionAction(electionId);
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
    const [member] = await db.select({ id: membershipRecords.id, memberRole: membershipRecords.memberRole, relationshipStatus: membershipRecords.relationshipStatus }).from(membershipRecords)
      .where(and(eq(membershipRecords.id, memberId), eq(membershipRecords.electionId, electionId), eq(membershipRecords.status, 'active'))).limit(1);
    const [voter] = await db.select({ id: voters.id, membershipRecordId: voters.membershipRecordId }).from(voters)
      .where(and(eq(voters.id, voterId), eq(voters.electionId, electionId))).limit(1);
    if (!member || !voter) throw new AppError('Member or voter not found in this election.');
    if (member.memberRole === 'spouse' && member.relationshipStatus !== 'approved') throw new AppError('This Spouse cannot be linked as a voter until the relationship is approved.');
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

/** Adds selected active register members to the voter list without duplicating voter contacts. */
export async function addMembersAsVoters(electionId: string, recordIds: string[]): Promise<ActionState> {
  return run(async () => {
    const { user, election } = await requireElectionMembershipRoleAction(electionId, managerRoles);
    assertDraft(election);
    if (!Array.isArray(recordIds) || recordIds.length < 1 || recordIds.length > 1000) {
      throw new AppError('Select between 1 and 1,000 membership records.');
    }
    const ids = [...new Set(recordIds)];
    if (ids.some((id) => !isUuid(id))) throw new AppError('One or more selected membership records are invalid.');
    const db = getDb();
    const selected = await db.select({
      id: membershipRecords.id, fullName: membershipRecords.fullName, email: membershipRecords.email,
      phone: membershipRecords.phone, status: membershipRecords.status,
      memberRole: membershipRecords.memberRole, relationshipStatus: membershipRecords.relationshipStatus,
    }).from(membershipRecords).where(and(eq(membershipRecords.electionId, electionId), inArray(membershipRecords.id, ids)));
    if (selected.length !== ids.length) throw new AppError('Some selected records no longer belong to this election. Refresh the page and try again.');

    const contacts = selected.flatMap((r) => [r.email, r.phone]).filter((v): v is string => !!v);
    const emailContacts = contacts.filter((v) => v.includes('@'));
    const phoneContacts = contacts.filter((v) => !v.includes('@'));
    const matchConditions = [
      ...(emailContacts.length ? [inArray(voters.email, emailContacts)] : []),
      ...(phoneContacts.length ? [inArray(voters.phone, phoneContacts)] : []),
      inArray(voters.membershipRecordId, ids),
    ];
    const existing = await db.select({ email: voters.email, phone: voters.phone, membershipRecordId: voters.membershipRecordId })
      .from(voters).where(and(eq(voters.electionId, electionId), or(...matchConditions)));
    const existingEmails = new Set(existing.map((v) => v.email).filter((v): v is string => !!v));
    const existingPhones = new Set(existing.map((v) => v.phone).filter((v): v is string => !!v));
    const existingMembers = new Set(existing.map((v) => v.membershipRecordId).filter((v): v is string => !!v));
    const seenEmails = new Set<string>();
    const seenPhones = new Set<string>();
    const candidates = selected.filter((member) => {
      if (member.status !== 'active' || (!member.email && !member.phone) || existingMembers.has(member.id)) return false;
      if (member.memberRole === 'spouse' && member.relationshipStatus !== 'approved') return false;
      if (member.email && (existingEmails.has(member.email) || seenEmails.has(member.email))) return false;
      if (member.phone && (existingPhones.has(member.phone) || seenPhones.has(member.phone))) return false;
      if (member.email) seenEmails.add(member.email);
      if (member.phone) seenPhones.add(member.phone);
      return true;
    });
    if (!candidates.length) throw new AppError('No selected active members have contact details that can be added as new voters.');
    const inserted = await db.insert(voters).values(candidates.map((member) => ({
      electionId, membershipRecordId: member.id, name: member.fullName, email: member.email, phone: member.phone,
    }))).onConflictDoNothing().returning({ id: voters.id });
    const added = inserted.length;
    const skipped = selected.length - added;
    await logAudit({ actor: user.email, action: 'membership.add_as_voters', electionId, meta: { selected: selected.length, added, skipped } });
    revalidatePath(`/admin/elections/${electionId}`, 'layout');
    return `Added ${added} voter(s). Skipped ${skipped} record(s) because they were inactive, lacked contact details, had pending relationship review, or were already on the voter list.`;
  });
}

export async function membershipRowsForAdmin(electionId: string, query = '') {
  const { user } = await requireElectionAction(electionId);
  const roles = await electionMembershipRoleList(user, electionId);
  if (!roles.some((r) => viewerRoles.includes(r))) throw new AppError('You do not have permission for the membership register.');
  const db = getDb();
  const rows = await db.select().from(membershipRecords).where(eq(membershipRecords.electionId, electionId)).orderBy(asc(membershipRecords.fullName)).limit(1000);
  const q = query.trim().toLowerCase();
  return rows.map((r) => ({ row: r, membershipNumber: tryDecryptMembershipNumber(r.membershipNumberEnc) }))
    .filter(({ row, membershipNumber }) => !q || row.fullName.toLowerCase().includes(q) || row.email?.toLowerCase().includes(q) || row.phone?.includes(q) || membershipNumber?.toLowerCase().includes(q))
    .map(({ row, membershipNumber }) => ({ id: row.id, electionId: row.electionId, membershipNumber, fullName: row.fullName,
      email: row.email, phone: row.phone, status: row.status, memberRole: row.memberRole, spouseOfId: row.spouseOfId,
      relationshipStatus: row.relationshipStatus, importSource: row.importSource, createdAt: row.createdAt, updatedAt: row.updatedAt }));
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

