'use server';

import { and, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireElectionAction } from '@/lib/authz';
import { parseVoterCsv, type VoterPreviewRow } from '@/lib/csv';
import { getDb } from '@/lib/db/client';
import { isUuid } from '@/lib/db/queries';
import { voters } from '@/lib/db/schema';
import { assertDraft } from '@/lib/election-rules';
import { normalisePhone } from '@/lib/phone';
import { voterSchema } from '@/lib/validators';
import { logUnexpectedError } from '@/lib/errors/diagnostics';

const refresh = (id: string) => revalidatePath(`/admin/elections/${id}`, 'layout');
const MAX_CSV_CHARS = 500_000;

function csvCallingCode(value?: string) {
  const code = (value ?? process.env.DEFAULT_COUNTRY_CALLING_CODE ?? '').replace(/\D/g, '');
  if (code.length > 3) throw new AppError('Select a valid default country calling code for phone numbers in the CSV.');
  return code || undefined;
}

async function existingEmails(electionId: string) {
  const rows = await getDb().select({ e: voters.email, p: voters.phone }).from(voters).where(eq(voters.electionId, electionId));
  return new Set(rows.flatMap((r) => [r.e, r.p]).filter((x): x is string => !!x));
}

export type PreviewResult =
  | { ok: true; rows: VoterPreviewRow[]; counts: Record<VoterPreviewRow['status'], number> }
  | { ok: false; error: string };

/** Step 1 of CSV import: validate + dedupe, write nothing. */
export async function previewVoters(electionId: string, csv: string, countryCode?: string): Promise<PreviewResult> {
  try {
    const { election } = await requireElectionAction(electionId);
    assertDraft(election);
    if (csv.length > MAX_CSV_CHARS) throw new AppError('File too large (maximum 500 KB).', { code: 'VTR_IMPORT_INVALID' });
    const rows = parseVoterCsv(csv, await existingEmails(electionId), csvCallingCode(countryCode));
    const counts = { valid: 0, invalid: 0, duplicate: 0, existing: 0 };
    for (const r of rows) counts[r.status]++;
    return { ok: true, rows, counts };
  } catch (e) {
    return { ok: false, error: e instanceof AppError || e instanceof Error ? e.message : 'Could not read the file.' };
  }
}

/** Step 2: re-parse on the server (never trust the client's preview) and insert the valid rows. */
export async function importVoters(electionId: string, csv: string, countryCode?: string): Promise<{
  ok: boolean; message: string; importedCount?: number; totalCount?: number; errorCode?: string; referenceId?: string;
}> {
  let importedCount = 0;
  let totalCount = 0;
  try {
    const { user, election } = await requireElectionAction(electionId);
    assertDraft(election);
    if (csv.length > MAX_CSV_CHARS) throw new AppError('File too large (maximum 500 KB).', { code: 'VTR_IMPORT_INVALID' });
    const valid = parseVoterCsv(csv, await existingEmails(electionId), csvCallingCode(countryCode)).filter((r) => r.status === 'valid');
    if (valid.length === 0) throw new AppError('No new valid voters to import. Review invalid rows or refresh to confirm existing records.', { code: 'VTR_IMPORT_INVALID' });
    totalCount = valid.length;
    const db = getDb();
    for (let i = 0; i < valid.length; i += 500) {
      const inserted = await db
        .insert(voters)
        .values(valid.slice(i, i + 500).map((r) => ({ electionId, email: r.email, phone: r.phone, name: r.name })))
        .onConflictDoNothing()
        .returning({ id: voters.id });
      importedCount += inserted.length;
    }
    if (!importedCount) throw new AppError('Those records were already added. Refresh the voter list to confirm.');
    let auditReferenceId: string | undefined;
    try {
      await logAudit({ actor: user.email, action: 'voters.import', electionId, meta: { count: importedCount } });
    } catch (error) {
      // The voter records are already saved; do not tell the user that the import failed.
      auditReferenceId = logUnexpectedError('voters.import.audit', error);
    }
    refresh(electionId);
    const skipped = totalCount - importedCount;
    return { ok: true, importedCount, totalCount, referenceId: auditReferenceId,
      message: `Imported ${importedCount} voter(s)${skipped ? `; ${skipped} duplicate row(s) were skipped` : ''}.${auditReferenceId ? ` The import is complete, but its audit confirmation failed. Reference: ${auditReferenceId}` : ''}` };
  } catch (error) {
    if (importedCount > 0) {
      const referenceId = logUnexpectedError('voters.import.partial', error);
      refresh(electionId);
      return {
        ok: false, importedCount, totalCount, errorCode: 'FILE_IMPORT_PARTIAL', referenceId,
        message: `The import stopped after saving ${importedCount} of ${totalCount} valid voter row(s). Refresh the voter list to confirm; preview the CSV again to import any rows still missing. Reference: ${referenceId}`,
      };
    }
    const result = await run(async () => { throw error; });
    return { ok: false, errorCode: result?.errorCode, referenceId: result?.referenceId, message: result?.error ?? 'The voter import could not be completed.' };
  }
}

export async function addVoter(electionId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    assertDraft(election);
    const v = voterSchema.parse({ email: getStr(fd, 'email'), phone: getStr(fd, 'phone'), name: getStr(fd, 'name') });
    const phone = v.phone ? normalisePhone(v.phone) : null;
    if (phone && !phone.ok) throw new AppError(phone.error);
    const res = await getDb()
      .insert(voters)
      .values({ electionId, email: v.email ?? null, phone: phone?.ok ? phone.e164 : null, name: v.name ?? null })
      .onConflictDoNothing()
      .returning({ id: voters.id });
    if (res.length === 0) throw new AppError('That email or phone is already on the voter list.');
    await logAudit({ actor: user.email, action: 'voters.add', electionId });
    refresh(electionId);
    return 'Voter added.';
  });
}

export async function removeVoter(electionId: string, voterId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    assertDraft(election);
    if (!isUuid(voterId)) throw new AppError('Voter not found.');
    await getDb().delete(voters).where(and(eq(voters.id, voterId), eq(voters.electionId, electionId)));
    await logAudit({ actor: user.email, action: 'voters.remove', electionId });
    refresh(electionId);
    return 'Voter removed.';
  });
}
