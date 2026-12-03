'use server';

import { and, eq, max, ne } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireElectionAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { isUuid } from '@/lib/db/queries';
import { eligibilityRules, membershipRecords, nominations, options } from '@/lib/db/schema';
import { electionMembershipRoleList, isSuper } from '@/lib/authz';
import { assertDraft } from '@/lib/election-rules';

const refresh = (id: string) => revalidatePath(`/admin/elections/${id}`, 'layout');

async function load(electionId: string, nominationId: string) {
  if (!isUuid(nominationId)) throw new AppError('Nomination not found.');
  const [n] = await getDb()
    .select()
    .from(nominations)
    .where(and(eq(nominations.id, nominationId), eq(nominations.electionId, electionId)))
    .limit(1);
  if (!n) throw new AppError('Nomination not found.');
  return n;
}

/** Approving turns the nomination into a candidate option (sharing the uploaded photo). Draft only. */
export async function approveNomination(electionId: string, nominationId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    assertDraft(election);
    const n = await load(electionId, nominationId);
    if (n.status === 'approved') throw new AppError('Already approved.');
    if (election.contestantEligibility !== 'legacy' && !isSuper(user) && !(await electionMembershipRoleList(user, electionId)).includes('eligibility_manager')) {
      throw new AppError('An eligibility manager must approve contestants under this election’s eligibility settings.');
    }
    const [required] = await getDb().select({ id: eligibilityRules.id }).from(eligibilityRules).where(and(eq(eligibilityRules.electionId, electionId), eq(eligibilityRules.required, true))).limit(1);
    if (required && !n.eligibilityAccepted) throw new AppError('This contestant has not confirmed the election eligibility requirements.');
    if (election.contestantEligibility === 'members_only' && (!n.membershipRecordId || n.candidateType !== 'member')) {
      throw new AppError('This election accepts registered members only; verify the contestant’s membership before approval.');
    }
    if (election.contestantEligibility === 'members_or_external' && !['member', 'external'].includes(n.candidateType)) {
      throw new AppError('The contestant must confirm whether they are applying as a member or external candidate.');
    }
    if (n.membershipRecordId) {
      const [member] = await getDb().select({ id: membershipRecords.id, status: membershipRecords.status }).from(membershipRecords)
        .where(and(eq(membershipRecords.id, n.membershipRecordId), eq(membershipRecords.electionId, electionId))).limit(1);
      if (!member || member.status !== 'active') throw new AppError('The contestant’s membership record is not active.');
    }
    const db = getDb();
    const [m] = await db.select({ x: max(options.sortOrder) }).from(options).where(eq(options.electionId, electionId));
    const optionId = crypto.randomUUID();
    await db.batch([
      db.insert(options).values({
        id: optionId,
        electionId,
        label: n.fullName,
        description: n.manifesto,
        position: n.position,
        imageUrl: n.photoUrl,
        imagePath: n.photoPath,
        candidateEmail: n.email,
        membershipRecordId: n.membershipRecordId,
        candidateType: n.candidateType,
        sortOrder: (m?.x ?? -1) + 1,
      }),
      db
        .update(nominations)
        .set({ status: 'approved', optionId, reviewedBy: user.email, reviewNote: null })
        .where(eq(nominations.id, n.id)),
    ]);
    await logAudit({ actor: user.email, action: 'nomination.approve', electionId, meta: { nominationId: n.id } });
    refresh(electionId);
    return 'Approved and added as a candidate.';
  });
}

export async function rejectNomination(electionId: string, nominationId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    assertDraft(election);
    const n = await load(electionId, nominationId);
    if (n.status === 'approved') throw new AppError('Remove the candidate from the Options tab first.');
    await getDb()
      .update(nominations)
      .set({ status: 'rejected', reviewNote: getStr(fd, 'note')?.slice(0, 500) ?? null, reviewedBy: user.email })
      .where(and(eq(nominations.id, n.id), ne(nominations.status, 'approved')));
    await logAudit({ actor: user.email, action: 'nomination.reject', electionId, meta: { nominationId: n.id } });
    refresh(electionId);
    return 'Nomination rejected.';
  });
}
