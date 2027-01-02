'use server';

import { and, eq, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireOrganisationAction, requireSuperAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { isUuid } from '@/lib/db/queries';
import { adminOrganisationAssignments, admins, departments, elections, organisations } from '@/lib/db/schema';
import { isOwnUpload } from '@/lib/upload-policy';
import { imageDimensions } from '@/lib/image-dimensions';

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


async function checkedBrandAsset(ownerId: string, url: string | undefined, path: string | undefined, minimumWidth = 120, minimumHeight = 60) {
  if (!url && !path) return null;
  if (!url || !path || !isOwnUpload('branding', ownerId, url, path)) throw new AppError('Please upload the branding image again.');
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new AppError('Could not verify the uploaded branding image.');
  const type = response.headers.get('content-type')?.split(';')[0];
  if (type !== 'image/jpeg' && type !== 'image/png') throw new AppError('Branding images must be JPEG or PNG.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 2 * 1024 * 1024) throw new AppError('Branding images must be no larger than 2 MB.');
  const dimensions = imageDimensions(bytes);
  if (!dimensions || dimensions.width < minimumWidth || dimensions.height < minimumHeight) throw new AppError(`Image must be at least ${minimumWidth} × ${minimumHeight} pixels.`);
  return { url, path };
}

export async function saveOrganisationBranding(organisationId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    if (!isUuid(organisationId)) throw new AppError('Organisation not found.');
    const actor = await requireOrganisationAction(organisationId, 'organisation.branding.manage');
    const db = getDb();
    const [org] = await db.select().from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    if (!org) throw new AppError('Organisation not found.');
    const name = (getStr(fd, 'name') ?? '').trim();
    const address = (getStr(fd, 'address') ?? '').trim();
    const phone = (getStr(fd, 'phone') ?? '').trim();
    const email = (getStr(fd, 'email') ?? '').trim();
    const website = (getStr(fd, 'website') ?? '').trim();
    const mode = getStr(fd, 'brandingMode') ?? 'logos';
    const layout = getStr(fd, 'brandingLogoLayout') ?? 'left';
    if (!name || name.length > 120 || address.length > 300 || phone.length > 40 || email.length > 254 || website.length > 200) throw new AppError('Check the organisation branding fields and their maximum lengths.');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError('Enter a valid organisation email address.');
    if (website && !/^https?:\/\//i.test(website)) throw new AppError('Website must begin with http:// or https://.');
    if (!['none','banner','logos','letterhead'].includes(mode) || !['left','right','both'].includes(layout)) throw new AppError('Choose a valid branding style.');
    const asset = async (urlField: string, pathField: string, clearField: string, ownerId: string, existingUrl: string | null, existingPath: string | null, minWidth = 120, minHeight = 60) => {
      if (getStr(fd, clearField) === 'true') return null;
      const url = getStr(fd, urlField);
      const path = getStr(fd, pathField);
      if (url && path) return checkedBrandAsset(ownerId, url, path, minWidth, minHeight);
      if (url || path) throw new AppError('Please upload the branding image again.');
      return existingUrl ? { url: existingUrl, path: existingPath } : null;
    };
    const banner = await asset('bannerUrl', 'bannerPath', 'clearBanner', organisationId, org.brandingBannerUrl, org.brandingBannerPath, 1600, 400);
    const primary = await asset('primaryLogoUrl', 'primaryLogoPath', 'clearPrimary', organisationId, org.logoUrl, org.logoPath);
    const secondary = await asset('secondaryLogoUrl', 'secondaryLogoPath', 'clearSecondary', organisationId, org.secondaryLogoUrl, org.secondaryLogoPath);
    if (mode === 'banner' && !banner) throw new AppError('Upload an organisation banner before selecting banner style.');
    await db.update(organisations).set({
      name, address: address || null, contactPhone: phone || null, contactEmail: email || null, brandingWebsite: website || null,
      brandingMode: mode as 'none'|'banner'|'logos'|'letterhead', brandingLogoLayout: layout as 'left'|'right'|'both',
      brandingBannerUrl: banner?.url ?? null, brandingBannerPath: banner?.path ?? null, logoUrl: primary?.url ?? null, logoPath: primary?.path ?? null, secondaryLogoUrl: secondary?.url ?? null, secondaryLogoPath: secondary?.path ?? null,
      updatedAt: new Date(),
    }).where(eq(organisations.id, organisationId));
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'organisation.branding.update', organisationId, targetType: 'organisation', targetId: organisationId, meta: { mode, layout } });
    revalidatePath('/admin/organisations');
    revalidatePath('/admin/elections/new');
    return 'Organisation details and branding saved.';
  });
}

export async function createDepartment(organisationId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    if (!isUuid(organisationId)) throw new AppError('Organisation not found.');
    const actor = await requireOrganisationAction(organisationId, 'organisation.branding.manage');
    const name = (getStr(fd, 'name') ?? '').trim();
    if (!name || name.length > 120) throw new AppError('Enter a department name up to 120 characters.');
    const slug = slugify(name);
    if (!slug) throw new AppError('Enter a valid department name.');
    const [row] = await getDb().insert(departments).values({ organisationId, name, slug }).onConflictDoNothing().returning({ id: departments.id });
    if (!row) throw new AppError('A department with this name already exists in the organisation.');
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'department.create', organisationId, targetType: 'department', targetId: row.id, meta: { name } });
    revalidatePath('/admin/organisations');
    return 'Department created.';
  });
}

export async function renameDepartment(departmentId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    if (!isUuid(departmentId)) throw new AppError('Department not found.');
    const db = getDb();
    const [department] = await db.select().from(departments).where(eq(departments.id, departmentId)).limit(1);
    if (!department) throw new AppError('Department not found.');
    const actor = await requireOrganisationAction(department.organisationId, 'organisation.branding.manage');
    if (department.archivedAt) throw new AppError('Archived departments are read-only. Restore the department before changing its name.');
    const name = (getStr(fd, 'name') ?? '').trim();
    if (!name || name.length > 120) throw new AppError('Enter a department name up to 120 characters.');
    const slug = slugify(name);
    if (!slug) throw new AppError('Enter a valid department name.');
    const [updated] = await db.update(departments).set({ name, slug, updatedAt: new Date() })
      .where(eq(departments.id, departmentId)).returning({ id: departments.id });
    if (!updated) throw new AppError('Department could not be updated.');
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'department.rename', organisationId: department.organisationId, targetType: 'department', targetId: departmentId, meta: { previousName: department.name, name } });
    revalidatePath('/admin/organisations');
    revalidatePath('/admin/elections/new');
    return 'Department name updated.';
  });
}

export async function saveDepartmentBranding(departmentId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    if (!isUuid(departmentId)) throw new AppError('Department not found.');
    const db = getDb();
    const [department] = await db.select().from(departments).where(eq(departments.id, departmentId)).limit(1);
    if (!department) throw new AppError('Department not found.');
    const actor = await requireOrganisationAction(department.organisationId, 'organisation.branding.manage');
    if (department.archivedAt) throw new AppError('Archived departments are read-only. Restore the department before changing its branding.');
    const primaryMode = getStr(fd, 'primaryLogoMode') ?? 'inherit';
    const secondaryMode = getStr(fd, 'secondaryLogoMode') ?? 'inherit';
    if (!['inherit','custom','hidden'].includes(primaryMode) || !['inherit','custom','hidden'].includes(secondaryMode)) throw new AppError('Choose valid logo inheritance settings.');
    const asset = async (urlField: string, pathField: string, clearField: string, existingUrl: string | null, existingPath: string | null) => {
      if (getStr(fd, clearField) === 'true') return null;
      const url = getStr(fd, urlField);
      const path = getStr(fd, pathField);
      if (url && path) return checkedBrandAsset(departmentId, url, path);
      if (url || path) throw new AppError('Please upload the department logo again.');
      return existingUrl ? { url: existingUrl, path: existingPath } : null;
    };
    const primary = primaryMode === 'custom' ? await asset('primaryLogoUrl', 'primaryLogoPath', 'clearPrimary', department.primaryLogoUrl, department.primaryLogoPath) : null;
    const secondary = secondaryMode === 'custom' ? await asset('secondaryLogoUrl', 'secondaryLogoPath', 'clearSecondary', department.secondaryLogoUrl, department.secondaryLogoPath) : null;
    if (primaryMode === 'custom' && !primary) throw new AppError('Upload the department primary logo.');
    if (secondaryMode === 'custom' && !secondary) throw new AppError('Upload the department secondary logo.');
    await db.update(departments).set({
      primaryLogoMode: primaryMode as 'inherit'|'custom'|'hidden', primaryLogoUrl: primary?.url ?? null, primaryLogoPath: primary?.path ?? null,
      secondaryLogoMode: secondaryMode as 'inherit'|'custom'|'hidden', secondaryLogoUrl: secondary?.url ?? null, secondaryLogoPath: secondary?.path ?? null,
      updatedAt: new Date(),
    }).where(eq(departments.id, departmentId));
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'department.branding.update', organisationId: department.organisationId, targetType: 'department', targetId: departmentId, meta: { primaryMode, secondaryMode } });
    revalidatePath('/admin/organisations');
    revalidatePath('/admin/elections/new');
    return 'Department logo settings saved.';
  });
}

/** Archive or restore a department without deleting its historical election references. */
export async function setDepartmentArchived(departmentId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    if (!isUuid(departmentId)) throw new AppError('Department not found.');
    const db = getDb();
    const [department] = await db.select().from(departments).where(eq(departments.id, departmentId)).limit(1);
    if (!department) throw new AppError('Department not found.');
    const actor = await requireOrganisationAction(department.organisationId, 'organisation.branding.manage');
    const archived = getStr(fd, 'archived') === 'true';
    if (archived === Boolean(department.archivedAt)) {
      throw new AppError(archived ? 'This department is already archived.' : 'This department is already active.');
    }
    const changedAt = archived ? new Date() : null;
    await db.update(departments).set({ archivedAt: changedAt, updatedAt: new Date() }).where(eq(departments.id, departmentId));
    await logAudit({
      actor: actor.email, actorId: actor.id,
      action: archived ? 'department.archive' : 'department.restore',
      organisationId: department.organisationId, targetType: 'department', targetId: departmentId,
      meta: { name: department.name, archivedAt: changedAt?.toISOString() ?? null },
    });
    revalidatePath('/admin/organisations');
    revalidatePath('/admin/elections/new');
    return archived
      ? 'Department archived. Existing elections keep their department reference and saved branding.'
      : 'Department restored and available for new elections.';
  });
}

export async function setOrganisationStatus(_p: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const organisationId = getStr(fd, 'organisationId') ?? '';
    const status = getStr(fd, 'status') ?? '';
    if (!isUuid(organisationId) || !['active', 'suspended', 'deactivated'].includes(status)) {
      throw new AppError('Choose a valid organisation and status.');
    }
    const db = getDb();
    const [current] = await db.select({ id: organisations.id, name: organisations.name, status: organisations.status })
      .from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    if (!current) throw new AppError('Organisation not found.');
    if (current.status === status) throw new AppError('The organisation already has this status.');
    const changed = await db.update(organisations).set({ status: status as 'active' | 'suspended' | 'deactivated', updatedAt: new Date() })
      .where(sql`${organisations.id}=${organisationId}::uuid AND NOT EXISTS (
        SELECT 1 FROM organisation_applications a INNER JOIN organisation_application_invitation_deliveries d ON d.application_id=a.id
        WHERE a.provisioned_organisation_id=${organisations.id} AND d.status IN ('sending','unknown')
      )`).returning({ id: organisations.id });
    if (!changed.length) throw new AppError('This organisation has an invitation delivery in progress or an unresolved delivery outcome. Reconcile it before changing organisation status.');
    await logAudit({
      actor: actor.email, actorId: actor.id,
      action: 'organisation.status.change', organisationId,
      targetType: 'organisation', targetId: organisationId,
      meta: { previousStatus: current.status, status, name: current.name },
    });
    revalidatePath('/admin/organisations');
    revalidatePath('/admin');
    return status === 'active' ? 'Organisation access restored.' : status === 'suspended' ? 'Organisation suspended.' : 'Organisation deactivated and archived from active operations.';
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
    const [account] = await db.select({ id: admins.id, role: admins.role, accountStatus: admins.accountStatus, isActive: admins.isActive }).from(admins).where(eq(admins.id, adminId)).limit(1);
    const [organisation] = await db.select({ id: organisations.id, status: organisations.status }).from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    if (!account || account.role !== 'system_admin' || !organisation) throw new AppError('An existing System Admin account and organisation are required. Platform accounts and other administrator roles cannot be assigned through this action.');
    if (assigned && (account.accountStatus === 'deactivated' || !account.isActive)) throw new AppError('Activate this administrator account before assigning organisation access.');
    if (assigned && organisation.status !== 'active') throw new AppError('Activate the organisation before assigning a System Admin.');
    if (assigned) {
      await db.insert(adminOrganisationAssignments).values({ adminId, organisationId, role: 'system_admin', status: 'active', assignedBy: actor.id })
        .onConflictDoUpdate({ target: [adminOrganisationAssignments.adminId, adminOrganisationAssignments.organisationId], set: { role: 'system_admin', status: 'active', assignedBy: actor.id, effectiveAt: new Date(), expiresAt: null } });
    } else {
      const revoked = await db.update(adminOrganisationAssignments).set({ status: 'revoked' }).where(sql`${adminOrganisationAssignments.adminId}=${adminId}::uuid
        AND ${adminOrganisationAssignments.organisationId}=${organisationId}::uuid
        AND NOT EXISTS (
          SELECT 1 FROM organisation_applications a INNER JOIN organisation_application_invitation_deliveries d ON d.application_id=a.id
          WHERE a.provisioned_organisation_id=${organisationId}::uuid AND d.status IN ('sending','unknown')
            AND lower(a.designated_admin_email)=lower((SELECT email FROM admins WHERE id=${adminId}::uuid))
        )`).returning({ adminId: adminOrganisationAssignments.adminId });
      if (!revoked.length) throw new AppError('This administrator has an invitation delivery in progress or an unresolved delivery outcome. Reconcile it before revoking the assignment.');
    }
    await logAudit({ actor: actor.email, actorId: actor.id, action: assigned ? 'organisation.admin.assign' : 'organisation.admin.revoke', organisationId, targetType: 'admin', targetId: adminId });
    revalidatePath('/admin/organisations');
    revalidatePath('/admin/admins');
    return assigned ? 'System Admin assigned.' : 'Organisation access revoked.';
  });
}

export async function assignLegacyElectionsBulk(_p: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const organisationId = getStr(fd, 'organisationId') ?? '';
    const electionIds = [...new Set(fd.getAll('electionIds').filter((value): value is string => typeof value === 'string'))];
    if (!isUuid(organisationId)) throw new AppError('Choose a valid organisation.');
    if (electionIds.length === 0 || electionIds.length > 500 || electionIds.some((id) => !isUuid(id))) {
      throw new AppError('Select between 1 and 500 valid legacy elections.');
    }
    const db = getDb();
    const [organisation] = await db.select({ id: organisations.id, status: organisations.status })
      .from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    if (!organisation || organisation.status !== 'active') throw new AppError('Choose an active organisation.');
    const rows = await db.transaction(async (tx) => {
      const assigned = [];
      for (const electionId of electionIds) {
        const [row] = await tx.update(elections).set({ organisationId })
          .where(and(eq(elections.id, electionId), isNull(elections.organisationId)))
          .returning({ id: elections.id, title: elections.title });
        if (!row) throw new AppError('One or more selected elections were already assigned or no longer exist. No changes were saved.');
        assigned.push(row);
      }
      return assigned;
    });
    for (const row of rows) {
      await logAudit({ actor: actor.email, actorId: actor.id, action: 'election.organisation.assign', electionId: row.id, organisationId, targetType: 'election', targetId: row.id, meta: { title: row.title, bulk: true } });
    }
    revalidatePath('/admin/organisations');
    revalidatePath('/admin');
    return `${rows.length} legacy election${rows.length === 1 ? '' : 's'} assigned to the organisation.`;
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


/** System Admins may grant or revoke an Election Manager's organisation access, but cannot manage other System Admin roles. */
export async function setDelegatedAccountOrganisationAccess(_p: ActionState, fd: FormData) {
  return run(async () => {
    const organisationId = getStr(fd, 'organisationId') ?? '';
    const adminId = getStr(fd, 'adminId') ?? '';
    const assigned = getStr(fd, 'assigned') === 'true';
    const requestedRole = getStr(fd, 'role') ?? '';
    if (!isUuid(organisationId) || !isUuid(adminId)) throw new AppError('Account or organisation not found.');
    if (assigned && !['election_manager', 'assistant_election_manager'].includes(requestedRole)) {
      throw new AppError('Choose a valid organisation role.');
    }
    const actor = await requireOrganisationAction(organisationId, 'organisation.accounts.manage');
    const db = getDb();
    if (actor.id === adminId) throw new AppError('You cannot change your own organisation assignment.');
    const [target] = await db.select({ id: admins.id, role: admins.role, accountStatus: admins.accountStatus, isActive: admins.isActive })
      .from(admins).where(eq(admins.id, adminId)).limit(1);
    if (!target || target.role === 'super_admin' || target.role === 'platform_staff') {
      throw new AppError('Only customer administrator accounts can receive organisation roles.');
    }
    if (assigned && (target.accountStatus === 'deactivated' || !target.isActive)) {
      throw new AppError('Activate this administrator account before assigning organisation access.');
    }
    const [existingAssignment] = await db.select({ role: adminOrganisationAssignments.role })
      .from(adminOrganisationAssignments).where(and(
        eq(adminOrganisationAssignments.adminId, adminId),
        eq(adminOrganisationAssignments.organisationId, organisationId),
      )).limit(1);
    if (existingAssignment?.role === 'system_admin') {
      throw new AppError('A System Admin assignment can only be changed by a Super Admin.');
    }
    if (assigned) {
      await db.insert(adminOrganisationAssignments).values({
        adminId, organisationId, role: requestedRole as 'election_manager' | 'assistant_election_manager',
        status: 'active', assignedBy: actor.id, effectiveAt: new Date(), expiresAt: null,
      }).onConflictDoUpdate({
        target: [adminOrganisationAssignments.adminId, adminOrganisationAssignments.organisationId],
        set: { role: requestedRole as 'election_manager' | 'assistant_election_manager', status: 'active',
          assignedBy: actor.id, effectiveAt: new Date(), expiresAt: null },
      });
    } else {
      const revoked = await db.update(adminOrganisationAssignments).set({ status: 'revoked' }).where(sql`${adminOrganisationAssignments.adminId}=${adminId}::uuid
        AND ${adminOrganisationAssignments.organisationId}=${organisationId}::uuid
        AND NOT EXISTS (
          SELECT 1 FROM organisation_applications a INNER JOIN organisation_application_invitation_deliveries d ON d.application_id=a.id
          WHERE a.provisioned_organisation_id=${organisationId}::uuid AND d.status IN ('sending','unknown')
            AND lower(a.designated_admin_email)=lower((SELECT email FROM admins WHERE id=${adminId}::uuid))
        )`).returning({ adminId: adminOrganisationAssignments.adminId });
      if (!revoked.length) throw new AppError('This administrator has an invitation delivery in progress or an unresolved delivery outcome. Reconcile it before revoking the assignment.');
    }
    await logAudit({
      actor: actor.email, actorId: actor.id,
      action: assigned ? 'organisation.delegated_account.assign' : 'organisation.delegated_account.revoke',
      organisationId, targetType: 'admin', targetId: adminId,
      meta: { role: assigned ? requestedRole : 'revoked' },
    });
    revalidatePath('/admin/organisations');
    revalidatePath('/admin/admins');
    revalidatePath('/admin');
    return assigned ? 'Organisation role assigned.' : 'Organisation access revoked.';
  });
}
