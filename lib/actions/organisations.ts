'use server';

import { and, eq, isNull } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireSuperAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { isUuid } from '@/lib/db/queries';
import { adminOrganisationAssignments, admins, elections, organisations } from '@/lib/db/schema';

const slugify = (value: string) => value.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

export async function createOrganisation(_p: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const name = (getStr(fd, 'name') ?? '').trim();
    if (!name || name.length > 120) throw new AppError('Enter an organisation name up to 120 characters.');
    const slug = slugify(name);
    if (!slug) throw new AppError('The organisation name needs at least one letter or number.');
    const [row] = await getDb().insert(organisations).values({ name, slug, createdBy: actor.id }).onConflictDoNothing().returning({ id: organisations.id });
    if (!row) throw new AppError('An organisation with that name already exists.');
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'organisation.create', organisationId: row.id, targetType: 'organisation', targetId: row.id, meta: { name, slug } });
    revalidatePath('/admin/organisations');
    return 'Organisation created.';
  });
}

export async function setSystemAdminOrganisation(_p: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const adminId = getStr(fd, 'adminId') ?? '';
    const organisationId = getStr(fd, 'organisationId') ?? '';
    const assigned = getStr(fd, 'assigned') === 'true';
    if (!isUuid(adminId) || !isUuid(organisationId)) throw new AppError('System Admin or organisation not found.');
    const db = getDb();
    const [account] = await db.select({ id: admins.id, role: admins.role }).from(admins).where(eq(admins.id, adminId)).limit(1);
    const [organisation] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    if (!account || account.role !== 'system_admin' || !organisation) throw new AppError('System Admin or organisation not found.');
    if (assigned) {
      await db.insert(adminOrganisationAssignments).values({ adminId, organisationId, status: 'active', assignedBy: actor.id })
        .onConflictDoUpdate({ target: [adminOrganisationAssignments.adminId, adminOrganisationAssignments.organisationId], set: { status: 'active', assignedBy: actor.id, effectiveAt: new Date(), expiresAt: null } });
    } else {
      await db.update(adminOrganisationAssignments).set({ status: 'revoked' }).where(and(eq(adminOrganisationAssignments.adminId, adminId), eq(adminOrganisationAssignments.organisationId, organisationId)));
    }
    await logAudit({ actor: actor.email, actorId: actor.id, action: assigned ? 'organisation.admin.assign' : 'organisation.admin.revoke', organisationId, targetType: 'admin', targetId: adminId });
    revalidatePath('/admin/organisations');
    revalidatePath('/admin/admins');
    return assigned ? 'System Admin assigned.' : 'Organisation access revoked.';
  });
}

export async function assignLegacyElection(_p: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const electionId = getStr(fd, 'electionId') ?? '';
    const organisationId = getStr(fd, 'organisationId') ?? '';
    if (!isUuid(electionId) || !isUuid(organisationId)) throw new AppError('Election or organisation not found.');
    const [row] = await getDb().update(elections).set({ organisationId }).where(and(eq(elections.id, electionId), isNull(elections.organisationId))).returning({ id: elections.id, title: elections.title });
    if (!row) throw new AppError('Election not found or already assigned. Refresh and try again.');
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'election.organisation.assign', electionId, organisationId, targetType: 'election', targetId: electionId, meta: { title: row.title } });
    revalidatePath('/admin/organisations');
    revalidatePath('/admin');
    return 'Election assigned to organisation.';
  });
}
