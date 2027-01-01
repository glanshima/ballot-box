'use server';

import bcrypt from 'bcryptjs';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { signOut } from '@/auth';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { isLastActiveSuperAdmin } from '@/lib/admin-guards';
import { logAudit } from '@/lib/audit';
import { hasOrganisationPermission, requireAdminAction, requireOrganisationAction, requireSuperAction } from '@/lib/authz';
import { getDb, rowsOf } from '@/lib/db/client';
import { isUuid } from '@/lib/db/queries';
import { adminOrganisationAssignments, admins, organisations, platformAdminRoleAssignments, platformRoles } from '@/lib/db/schema';
import { appUrl } from '@/lib/env';
import { issuePasswordToken, type PasswordTokenPurpose } from '@/lib/password-tokens';
import { generateToken } from '@/lib/tokens';
import { adminCreateSchema, passwordSchema } from '@/lib/validators';
import { sendAdminSetupEmail } from '@/lib/email';
import { PLATFORM_STAFF_PERMISSIONS } from '@/lib/permissions';


function invitationBranding(org: {
  brandingMode: 'none' | 'banner' | 'logos' | 'letterhead';
  brandingLogoLayout: 'left' | 'right' | 'both';
  logoUrl: string | null;
  secondaryLogoUrl: string | null;
  brandingBannerUrl: string | null;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
}) {
  return {
    brandingMode: org.brandingMode,
    brandingLogoLayout: org.brandingLogoLayout,
    brandingBannerUrl: org.brandingBannerUrl,
    brandingLeftLogoUrl: org.brandingLogoLayout === 'right' ? null : org.logoUrl,
    brandingRightLogoUrl: org.brandingLogoLayout === 'left' ? null : org.secondaryLogoUrl,
    brandingOrgName: org.name,
    brandingOrgAddress: org.address,
    brandingOrgPhone: org.phone,
    brandingOrgEmail: org.email,
    brandingOrgWebsite: org.website,
  };
}

const resetLink = (raw: string) => `${appUrl()}/admin/reset?token=${encodeURIComponent(raw)}`;

/** Do not invalidate or replace a designated System Admin setup link while its delivery is unresolved. */
async function assertNoUnresolvedOrganisationInvitation(adminId: string) {
  const unresolved = rowsOf<{ application_id: string }>(await getDb().execute(sql`
    SELECT a.id AS application_id
    FROM organisation_applications a
    INNER JOIN admins u ON lower(u.email)=lower(a.designated_admin_email)
    INNER JOIN organisation_application_invitation_deliveries d ON d.application_id=a.id
    WHERE u.id=${adminId}::uuid AND d.status IN ('sending','unknown')
    LIMIT 1
  `));
  if (unresolved.length) {
    throw new AppError('This administrator has an invitation delivery in progress or an unresolved delivery outcome. Reconcile it before issuing or changing setup links.');
  }
}

/** Super Admin creates a System Admin; access starts only after the one-time invitation is redeemed. */
export async function createAdmin(_p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const v = adminCreateSchema.parse({ name: getStr(fd, 'name'), email: getStr(fd, 'email') });
    const organisationId = getStr(fd, 'organisationId') ?? '';
    if (!isUuid(organisationId)) throw new AppError('Choose an organisation for this System Admin.');
    const db = getDb();
    const [organisation] = await db.select({
      id: organisations.id, name: organisations.name, email: organisations.contactEmail,
      phone: organisations.contactPhone, address: organisations.address, logoUrl: organisations.logoUrl,
      secondaryLogoUrl: organisations.secondaryLogoUrl, brandingMode: organisations.brandingMode,
      brandingLogoLayout: organisations.brandingLogoLayout, brandingBannerUrl: organisations.brandingBannerUrl,
      website: organisations.brandingWebsite, status: organisations.status,
    }).from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    if (!organisation || organisation.status !== 'active') throw new AppError('Choose an active organisation for this System Admin.');
    // Neon HTTP does not support interactive db.transaction(). Use one atomic CTE
    // so the account and organisation assignment either both commit or neither does.
    const adminId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(generateToken(), 12);
    const result = await db.execute(sql`
      WITH inserted_admin AS (
        INSERT INTO admins (id, name, email, password_hash, role, account_status, is_active)
        VALUES (${adminId}::uuid, ${v.name}, ${v.email}, ${passwordHash}, 'system_admin', 'invitation_pending', true)
        ON CONFLICT (email) DO NOTHING
        RETURNING id
      ),
      inserted_assignment AS (
        INSERT INTO admin_organisation_assignments (admin_id, organisation_id, role, assigned_by, status)
        SELECT id, ${organisationId}::uuid, 'system_admin', ${user.id}::uuid, 'active'
        FROM inserted_admin
        RETURNING admin_id
      )
      SELECT admin_id AS id FROM inserted_assignment
    `);
    const [created] = rowsOf<{ id: string }>(result);
    if (!created) throw new AppError('An administrator already uses that email. Do not create another account or change the email. Open the existing System Admin account and use “Assign this existing account to another organisation” to grant access to the additional organisation.');
    const raw = await issuePasswordToken(adminId, 'invite');
    const link = resetLink(raw);
    let emailSent = false;
    try {
      await sendAdminSetupEmail({
        to: v.email, name: v.name, roleLabel: 'System Admin', link,
        branding: invitationBranding(organisation),
      });
      emailSent = true;
    } catch {
      // Account creation remains successful; the creator still receives a safe copy/share fallback link.
    }
    await logAudit({ actor: user.email, action: 'admin.invite', organisationId, targetType: 'admin', targetId: adminId, meta: { adminId, emailSent } });
    await logAudit({ actor: user.email, actorId: user.id, action: 'organisation.admin.assign', organisationId, targetType: 'admin', targetId: adminId, meta: { role: 'system_admin', source: 'invitation' } });
    revalidatePath('/admin/admins');
    revalidatePath('/admin/organisations');
    return { message: emailSent
      ? `System Admin created. The setup link was emailed directly to ${v.email}. You can also copy or share it below. The link expires in 30 minutes.`
      : `System Admin created, but the setup email could not be delivered. Copy or share the one-time link below (valid for 30 minutes).`, link };
  });
}


function selectedPlatformPermissions(fd: FormData) {
  const selected = [...new Set(fd.getAll('permissions')
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim()).filter(Boolean))];
  const allowed = new Set<string>(PLATFORM_STAFF_PERMISSIONS);
  if (!selected.length) throw new AppError('Select at least one platform permission.');
  if (selected.some((permission) => !allowed.has(permission))) {
    throw new AppError('One or more selected permissions are not assignable to platform staff.');
  }
  return selected;
}

/** Create a custom least-privilege platform role. Administrator-only powers cannot be delegated. */
export async function createPlatformRole(_p: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const name = (getStr(fd, 'name') ?? '').trim();
    const suppliedKey = (getStr(fd, 'roleKey') ?? '').trim().toLowerCase();
    const roleKey = (suppliedKey || name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')).slice(0, 50);
    if (name.length < 2 || name.length > 60) throw new AppError('Enter a role name between 2 and 60 characters.');
    if (!/^[a-z][a-z0-9_]{1,48}$/.test(roleKey)) throw new AppError('Role key must start with a letter and contain 2–49 lowercase letters, numbers or underscores.');
    const permissions = selectedPlatformPermissions(fd);
    const roleId = crypto.randomUUID();
    const permissionValues = sql.join(permissions.map((permission) => sql`(${permission})`), sql`, `);
    const created = rowsOf<{ id: string }>(await getDb().execute(sql`
      WITH inserted AS (
        INSERT INTO platform_roles (id, role_key, name, is_system, is_active, created_by_admin_id)
        VALUES (${roleId}::uuid, ${roleKey}, ${name}, false, true, ${actor.id}::uuid)
        ON CONFLICT (role_key) DO NOTHING RETURNING id
      ), granted AS (
        INSERT INTO platform_role_permissions (role_id, permission)
        SELECT inserted.id, selected.permission FROM inserted
        CROSS JOIN (VALUES ${permissionValues}) AS selected(permission)
        RETURNING role_id
      ) SELECT id FROM inserted
    `));
    if (!created.length) throw new AppError('A platform role with that key already exists.');
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'platform.role.create', targetType: 'platform_role', targetId: roleId, meta: { roleKey, name, permissions } });
    revalidatePath('/admin/platform-staff');
    return `Custom platform role “${name}” created.`;
  });
}

/** Update a custom role's name and permissions; built-in roles are immutable. */
export async function updatePlatformRole(roleId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    if (!isUuid(roleId)) throw new AppError('Platform role not found.');
    const name = (getStr(fd, 'name') ?? '').trim();
    if (name.length < 2 || name.length > 60) throw new AppError('Enter a role name between 2 and 60 characters.');
    const permissions = selectedPlatformPermissions(fd);
    const permissionValues = sql.join(permissions.map((permission) => sql`(${permission})`), sql`, `);
    const updated = rowsOf<{ id: string }>(await getDb().execute(sql`
      WITH target AS MATERIALIZED (
        SELECT id FROM platform_roles WHERE id = ${roleId}::uuid AND is_system = false AND is_active = true FOR UPDATE
      ), inserted AS (
        INSERT INTO platform_role_permissions (role_id, permission)
        SELECT target.id, selected.permission FROM target
        CROSS JOIN (VALUES ${permissionValues}) AS selected(permission)
        ON CONFLICT (role_id, permission) DO NOTHING RETURNING role_id
      ), removed AS (
        DELETE FROM platform_role_permissions existing USING target
        WHERE existing.role_id = target.id
          AND NOT EXISTS (SELECT 1 FROM (VALUES ${permissionValues}) AS desired(permission)
            WHERE desired.permission = existing.permission)
        RETURNING existing.role_id
      ), bumped AS (
        UPDATE admins SET session_version = session_version + 1
        WHERE id IN (SELECT assignment.admin_id FROM platform_admin_role_assignments assignment
          JOIN target ON target.id = assignment.role_id) RETURNING id
      ), renamed AS (
        UPDATE platform_roles SET name = ${name} WHERE id IN (SELECT id FROM target) RETURNING id
      ) SELECT id FROM renamed
    `));
    if (!updated.length) throw new AppError('Custom role not found or inactive. Built-in roles cannot be edited.');
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'platform.role.update', targetType: 'platform_role', targetId: roleId, meta: { name, permissions } });
    revalidatePath('/admin/platform-staff');
    return 'Custom platform role updated. Sessions of assigned staff have been invalidated.';
  });
}

/** Administrator provisions a separate platform-staff identity. */
export async function createPlatformStaff(_p: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const v = adminCreateSchema.parse({ name: getStr(fd, 'name'), email: getStr(fd, 'email') });
    const roleKeys = [...new Set(fd.getAll('roleKeys').filter((value): value is string => typeof value === 'string').map((value) => value.trim()).filter(Boolean))];
    if (!roleKeys.length || roleKeys.length > 5) throw new AppError('Choose between one and five platform roles.');
    const roles = await getDb().select({ id: platformRoles.id, roleKey: platformRoles.roleKey, name: platformRoles.name })
      .from(platformRoles).where(and(inArray(platformRoles.roleKey, roleKeys), eq(platformRoles.isActive, true)));
    if (roles.length !== roleKeys.length) throw new AppError('One or more selected platform roles are unavailable.');
    const adminId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(generateToken(), 12);
    // Bind each UUID as an individual scalar. Passing a JS array through the
    // Neon HTTP driver as uuid[] can produce an invalid PostgreSQL array value.
    const roleValues = sql.join(roles.map((role) => sql`(${role.id}::uuid)`), sql`, `);
    const created = rowsOf<{ id: string }>(await getDb().execute(sql`
      WITH inserted_admin AS (
        INSERT INTO admins (id, name, email, password_hash, role, account_status, is_active)
        VALUES (${adminId}::uuid, ${v.name}, ${v.email}, ${passwordHash}, 'platform_staff', 'invitation_pending', true)
        ON CONFLICT (email) DO NOTHING RETURNING id
      ), assigned AS (
        INSERT INTO platform_admin_role_assignments (admin_id, role_id, assigned_by_admin_id)
        SELECT inserted_admin.id, selected.role_id, ${actor.id}::uuid
        FROM inserted_admin CROSS JOIN (VALUES ${roleValues}) AS selected(role_id)
        RETURNING admin_id
      ) SELECT DISTINCT admin_id AS id FROM assigned
    `));
    if (!created.length) throw new AppError('An account with that email already exists.');
    const raw = await issuePasswordToken(adminId, 'invite');
    const link = resetLink(raw);
    const roleLabel = roles.map((role) => `Admin - ${role.name}`).join(', ');
    let emailSent = false;
    try {
      await sendAdminSetupEmail({ to: v.email, name: v.name, roleLabel, link });
      emailSent = true;
    } catch {
      // The one-time setup link remains available to the Administrator as a fallback.
    }
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'platform.staff.invite', targetType: 'admin', targetId: adminId, meta: { roleKeys, emailSent } });
    revalidatePath('/admin/platform-staff');
    return { message: emailSent
      ? `${roleLabel} invited. A setup link was emailed to ${v.email}; it expires in 30 minutes.`
      : `${roleLabel} created, but email delivery failed. Copy or share the one-time setup link below; it expires in 30 minutes.`, link };
  });
}

/** Replace platform role assignments and invalidate existing sessions immediately. */
export async function updatePlatformStaffRole(adminId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    if (!isUuid(adminId)) throw new AppError('Platform staff account not found.');
    const roleKeys = [...new Set(fd.getAll('roleKeys').filter((value): value is string => typeof value === 'string').map((value) => value.trim()).filter(Boolean))];
    if (!roleKeys.length || roleKeys.length > 5) throw new AppError('Choose between one and five platform roles.');
    const db = getDb();
    const roles = await db.select({ id: platformRoles.id, roleKey: platformRoles.roleKey, name: platformRoles.name })
      .from(platformRoles).where(and(inArray(platformRoles.roleKey, roleKeys), eq(platformRoles.isActive, true)));
    if (roles.length !== roleKeys.length) throw new AppError('One or more selected platform roles are unavailable.');
    const previousAssignments = await db.select({ roleKey: platformRoles.roleKey })
      .from(platformAdminRoleAssignments)
      .innerJoin(platformRoles, eq(platformRoles.id, platformAdminRoleAssignments.roleId))
      .where(eq(platformAdminRoleAssignments.adminId, adminId));
    const previousRoleKeys = previousAssignments.map((assignment) => assignment.roleKey);
    const nextRoleKeys = roles.map((role) => role.roleKey);
    const addedRoleKeys = nextRoleKeys.filter((key) => !previousRoleKeys.includes(key));
    const removedRoleKeys = previousRoleKeys.filter((key) => !nextRoleKeys.includes(key));
    const roleValues = sql.join(roles.map((role) => sql`(${role.id}::uuid)`), sql`, `);
    const updated = rowsOf<{ id: string }>(await db.execute(sql`
      WITH target AS MATERIALIZED (
        SELECT id FROM admins WHERE id = ${adminId}::uuid AND role = 'platform_staff'
          AND account_status IN ('active','suspended')
        FOR UPDATE
      ), desired_roles AS MATERIALIZED (
        SELECT selected.role_id
        FROM (VALUES ${roleValues}) AS selected(role_id)
      ), assigned AS (
        INSERT INTO platform_admin_role_assignments (admin_id, role_id, assigned_by_admin_id)
        SELECT target.id, desired_roles.role_id, ${actor.id}::uuid
        FROM target CROSS JOIN desired_roles
        ON CONFLICT (admin_id, role_id) DO NOTHING
        RETURNING admin_id
      ), removed AS (
        DELETE FROM platform_admin_role_assignments assignment
        USING target
        WHERE assignment.admin_id = target.id
          AND NOT EXISTS (
            SELECT 1 FROM desired_roles
            WHERE desired_roles.role_id = assignment.role_id
          )
        RETURNING assignment.admin_id
      ), bumped AS (
        UPDATE admins SET session_version = session_version + 1
        WHERE id IN (SELECT id FROM target) RETURNING id
      ) SELECT id FROM bumped
    `));
    if (!updated.length) throw new AppError('Platform staff account not found or invitation has not been redeemed.');
    await logAudit({
      actor: actor.email, actorId: actor.id, action: 'platform.staff.role_update',
      targetType: 'admin', targetId: adminId,
      meta: { assignedRoleKeys: nextRoleKeys, addedRoleKeys, removedRoleKeys },
    });
    revalidatePath('/admin/platform-staff');
    return `Platform roles updated: ${roles.map((role) => `Admin - ${role.name}`).join(', ')}. The staff member must sign in again.`;
  });
}

/** Activate or suspend a platform staff account; session version invalidates old sessions. */
export async function setPlatformStaffActive(adminId: string, active: boolean, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    if (!isUuid(adminId)) throw new AppError('Platform staff account not found.');
    const changed = rowsOf<{ id: string }>(await getDb().execute(sql`
      UPDATE admins SET is_active = ${active}, account_status = ${active ? 'active' : 'suspended'},
        session_version = session_version + 1
      WHERE id = ${adminId}::uuid AND role = 'platform_staff'
        AND ((${active} = true AND account_status = 'suspended') OR (${active} = false AND account_status = 'active'))
      RETURNING id
    `));
    if (!changed.length) throw new AppError('Platform staff account not found.');
    await logAudit({ actor: actor.email, actorId: actor.id, action: active ? 'platform.staff.activate' : 'platform.staff.suspend', targetType: 'admin', targetId: adminId, meta: {} });
    revalidatePath('/admin/platform-staff');
    return active ? 'Platform staff account activated. The staff member must sign in again.' : 'Platform staff account suspended and signed out.';
  });
}

/** System Admin provisions an EM or AEM inside an assigned organisation. */
export async function createElectionAccount(organisationId: string, role: 'election_manager' | 'assistant_election_manager', _p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireOrganisationAction(organisationId, role === 'election_manager' ? 'organisation.accounts.create_em' : 'organisation.accounts.create_aem');
    const v = adminCreateSchema.parse({ name: getStr(fd, 'name'), email: getStr(fd, 'email') });
    const db = getDb();
    // Keep this atomic on Neon HTTP: an unsupported interactive transaction
    // would fail before either statement can run.
    const adminId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(generateToken(), 12);
    const result = await db.execute(sql`
      WITH inserted_admin AS (
        INSERT INTO admins (id, name, email, password_hash, role, account_status, is_active)
        VALUES (${adminId}::uuid, ${v.name}, ${v.email}, ${passwordHash}, ${role}, 'invitation_pending', true)
        ON CONFLICT (email) DO NOTHING
        RETURNING id
      ),
      inserted_assignment AS (
        INSERT INTO admin_organisation_assignments (admin_id, organisation_id, role, assigned_by, status)
        SELECT id, ${organisationId}::uuid, ${role}, ${user.id}::uuid, 'active'
        FROM inserted_admin
        RETURNING admin_id
      )
      SELECT admin_id AS id FROM inserted_assignment
    `);
    const [created] = rowsOf<{ id: string }>(result);
    if (!created) throw new AppError('An account with that email already exists.');
    const [organisation] = await db.select({
      name: organisations.name,
      email: organisations.contactEmail,
      phone: organisations.contactPhone,
      address: organisations.address,
      logoUrl: organisations.logoUrl,
      secondaryLogoUrl: organisations.secondaryLogoUrl,
      brandingMode: organisations.brandingMode,
      brandingLogoLayout: organisations.brandingLogoLayout,
      brandingBannerUrl: organisations.brandingBannerUrl,
      website: organisations.brandingWebsite,
    }).from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    const raw = await issuePasswordToken(created.id, 'invite');
    const link = resetLink(raw);
    const roleLabel = role === 'election_manager' ? 'Election Manager' : 'Assistant Election Manager';
    let emailSent = false;
    try {
      await sendAdminSetupEmail({ to: v.email, name: v.name, roleLabel, link, branding: organisation ? invitationBranding(organisation) : undefined });
      emailSent = true;
    } catch {
      // Keep the newly provisioned account and expose a copy/share fallback to its creator.
    }
    await logAudit({ actor: user.email, actorId: user.id, action: 'admin.invite', organisationId, targetType: 'admin', targetId: created.id, meta: { role, emailSent } });
    await logAudit({ actor: user.email, actorId: user.id, action: 'organisation.delegated_account.assign', organisationId, targetType: 'admin', targetId: created.id, meta: { role, source: 'invitation' } });
    return { message: emailSent
      ? `${roleLabel} created. The setup link was emailed directly to ${v.email}. You can also copy or share it below. The link expires in 30 minutes.`
      : `${roleLabel} created, but the setup email could not be delivered. Copy or share the one-time link below (valid for 30 minutes).`, link };
  });
}

export async function setAdminActive(adminId: string, active: boolean, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    if (!isUuid(adminId)) throw new AppError('Admin not found.');
    if (!active && (await isLastActiveSuperAdmin(adminId))) {
      throw new AppError('You cannot deactivate the last active super admin.');
    }
    const changed = await getDb().update(admins)
      .set({ isActive: active, accountStatus: active ? 'active' : 'deactivated', sessionVersion: sql`${admins.sessionVersion} + 1` })
      .where(sql`${admins.id}=${adminId}::uuid AND (
        ${active}=true OR NOT EXISTS (
          SELECT 1 FROM admin_organisation_assignments aoa
          INNER JOIN organisation_applications a ON a.provisioned_organisation_id=aoa.organisation_id
          INNER JOIN organisation_application_invitation_deliveries d ON d.application_id=a.id
          WHERE aoa.admin_id=${admins.id} AND lower(a.designated_admin_email)=lower(${admins.email}) AND d.status IN ('sending','unknown')
        )
      )`).returning({ id: admins.id });
    if (!changed.length) throw new AppError('This administrator has an invitation delivery in progress or an unresolved delivery outcome. Reconcile it before deactivating the account.');
    await logAudit({ actor: user.email, action: active ? 'admin.activate' : 'admin.deactivate', meta: { adminId } });
    revalidatePath('/admin/admins');
    return active ? 'Admin re-activated.' : 'Admin deactivated (signed out immediately).';
  });
}

/** Issues a fresh one-time reset/invite link and invalidates the admin's earlier unused links. */
export async function issueAdminResetLink(adminId: string, purpose: PasswordTokenPurpose, _p: ActionState, _fd: FormData) {
  return run(async () => {
    if (!isUuid(adminId)) throw new AppError('Admin not found.');
    const user = await requireAdminAction();
    const [target] = await getDb().select({ id: admins.id, role: admins.role }).from(admins).where(eq(admins.id, adminId)).limit(1);
    if (!target) throw new AppError('Account not found.');
    if (target.role === 'system_admin') await assertNoUnresolvedOrganisationInvitation(adminId);
    if (user.role !== 'super_admin') {
      const orgs = await getDb().select({ organisationId: adminOrganisationAssignments.organisationId }).from(adminOrganisationAssignments)
        .where(and(eq(adminOrganisationAssignments.adminId, adminId), eq(adminOrganisationAssignments.status, 'active')));
      const allowed = await Promise.all(orgs.map((item) => hasOrganisationPermission(user, item.organisationId, 'organisation.accounts.manage')));
      if (!allowed.some(Boolean)) throw new AppError('This account is outside your organisation scope.');
    }
    const raw = await issuePasswordToken(adminId, purpose);
    await logAudit({ actor: user.email, action: 'admin.reset_link', meta: { adminId } });
    return { message: 'One-time link created (valid for 30 minutes, single use):', link: resetLink(raw) };
  });
}

/** Resend a pending administrator invitation. Issuing a new token invalidates every earlier unused link. */
export async function resendAdminInvite(adminId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const actor = await requireAdminAction();
    if (!isUuid(adminId)) throw new AppError('Admin not found.');
    const [target] = await getDb().select({
      id: admins.id, name: admins.name, email: admins.email, role: admins.role, accountStatus: admins.accountStatus,
    }).from(admins).where(eq(admins.id, adminId)).limit(1);
    if (!target || target.role === 'super_admin') throw new AppError('Administrator account not found.');
    if (target.accountStatus !== 'invitation_pending') throw new AppError('Only pending invitations can be resent.');
    if (target.role === 'system_admin') await assertNoUnresolvedOrganisationInvitation(adminId);
    const assignments = await getDb().select({
      organisationId: adminOrganisationAssignments.organisationId,
      role: adminOrganisationAssignments.role,
      name: organisations.name, email: organisations.contactEmail, phone: organisations.contactPhone,
      address: organisations.address, logoUrl: organisations.logoUrl,
      secondaryLogoUrl: organisations.secondaryLogoUrl, brandingMode: organisations.brandingMode,
      brandingLogoLayout: organisations.brandingLogoLayout, brandingBannerUrl: organisations.brandingBannerUrl,
      website: organisations.brandingWebsite,
    }).from(adminOrganisationAssignments)
      .innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
      .where(and(eq(adminOrganisationAssignments.adminId, adminId), eq(adminOrganisationAssignments.status, 'active')));
    let assignment = assignments[0];
    if (actor.role !== 'super_admin') {
      const allowed = await Promise.all(assignments.map(async (item) => ({
        item,
        allowed: await hasOrganisationPermission(actor, item.organisationId, 'organisation.accounts.manage'),
      })));
      assignment = allowed.find((entry) => entry.allowed)?.item;
      if (!assignment) throw new AppError('This account is outside your organisation scope.');
    }
    const raw = await issuePasswordToken(adminId, 'invite');
    const link = resetLink(raw);
    let emailSent = false;
    try {
      await sendAdminSetupEmail({
        to: target.email, name: target.name,
        roleLabel: assignment?.role === 'system_admin' ? 'System Admin' : assignment?.role === 'election_manager' ? 'Election Manager' : assignment?.role === 'assistant_election_manager' ? 'Assistant Election Manager' : target.role === 'platform_staff' ? 'BallotBox Platform Staff' : 'BallotBox Administrator',
        link,
        branding: assignment ? invitationBranding(assignment) : undefined,
      });
      emailSent = true;
    } catch {
      // The new link is still returned for a manual resend if email delivery fails.
    }
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'admin.invite.resend',
      organisationId: assignment?.organisationId, targetType: 'admin', targetId: adminId, meta: { emailSent } });
    revalidatePath('/admin/admins');
    revalidatePath('/admin/organisations');
    return { message: emailSent
      ? `A new setup link was emailed to ${target.email}. The previous unused link is now invalid.`
      : 'A new setup link was created, but email delivery failed. The previous unused link is now invalid; copy or share the new link below.',
      link };
  });
}

/** Corrects a pending administrator email and issues a replacement setup link. */
export async function updatePendingAdminEmail(adminId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    if (!isUuid(adminId)) throw new AppError('Administrator account not found.');
    const actor = await requireAdminAction();
    const db = getDb();
    const [target] = await db.select({
      id: admins.id, name: admins.name, email: admins.email, role: admins.role, accountStatus: admins.accountStatus,
    }).from(admins).where(eq(admins.id, adminId)).limit(1);
    if (!target || target.role === 'super_admin') throw new AppError('Administrator account not found.');
    if (target.accountStatus !== 'invitation_pending') throw new AppError('Email can only be corrected before the invitation is accepted.');
    if (target.role === 'system_admin') await assertNoUnresolvedOrganisationInvitation(adminId);

    let branding: ReturnType<typeof invitationBranding> | undefined;
    let organisationId: string | undefined;
    if (actor.role !== 'super_admin') {
      const assignments = await db.select({
        organisationId: adminOrganisationAssignments.organisationId,
        name: organisations.name, email: organisations.contactEmail, phone: organisations.contactPhone,
        address: organisations.address, logoUrl: organisations.logoUrl,
        secondaryLogoUrl: organisations.secondaryLogoUrl, brandingMode: organisations.brandingMode,
        brandingLogoLayout: organisations.brandingLogoLayout, brandingBannerUrl: organisations.brandingBannerUrl,
        website: organisations.brandingWebsite,
      }).from(adminOrganisationAssignments)
        .innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
        .where(and(eq(adminOrganisationAssignments.adminId, adminId), eq(adminOrganisationAssignments.status, 'active')));
      const allowed = await Promise.all(assignments.map(async (item) => ({
        item, allowed: await hasOrganisationPermission(actor, item.organisationId, 'organisation.accounts.manage'),
      })));
      const selected = allowed.find((entry) => entry.allowed)?.item;
      if (!selected) throw new AppError('This account is outside your organisation scope.');
      organisationId = selected.organisationId;
      branding = invitationBranding(selected);
    } else {
      const [assignment] = await db.select({
        organisationId: adminOrganisationAssignments.organisationId,
        name: organisations.name, email: organisations.contactEmail, phone: organisations.contactPhone,
        address: organisations.address, logoUrl: organisations.logoUrl,
        secondaryLogoUrl: organisations.secondaryLogoUrl, brandingMode: organisations.brandingMode,
        brandingLogoLayout: organisations.brandingLogoLayout, brandingBannerUrl: organisations.brandingBannerUrl,
        website: organisations.brandingWebsite,
      }).from(adminOrganisationAssignments)
        .innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
        .where(and(eq(adminOrganisationAssignments.adminId, adminId), eq(adminOrganisationAssignments.status, 'active')))
        .limit(1);
      if (assignment) {
        organisationId = assignment.organisationId;
        branding = invitationBranding(assignment);
      }
    }

    const parsed = adminCreateSchema.parse({ name: target.name, email: getStr(fd, 'email') });
    if (parsed.email === target.email) throw new AppError('Enter a different email address, or use Resend setup link.');
    const [duplicate] = await db.select({ id: admins.id }).from(admins).where(eq(admins.email, parsed.email)).limit(1);
    if (duplicate) throw new AppError('That email already belongs to another BallotBox account. Do not merge the accounts or change the email. If this is the same person, cancel email correction and assign the existing System Admin account to the additional organisation from the Admins page.');

    const [updated] = await db.update(admins).set({ email: parsed.email }).where(and(
      eq(admins.id, adminId),
      eq(admins.accountStatus, 'invitation_pending'),
      sql`NOT EXISTS (
        SELECT 1
        FROM organisation_applications application
        INNER JOIN organisation_application_invitation_deliveries delivery
          ON delivery.application_id=application.id
        WHERE lower(application.designated_admin_email)=lower(${admins.email})
          AND delivery.status IN ('sending','unknown')
      )`,
    )).returning({ id: admins.id });
    if (!updated) throw new AppError('The invitation is no longer pending. Refresh and try again.');

    const raw = await issuePasswordToken(adminId, 'invite');
    const link = resetLink(raw);
    let emailSent = false;
    try {
      await sendAdminSetupEmail({
        to: parsed.email, name: target.name,
        roleLabel: organisationId ? 'BallotBox Organisation Administrator' : target.role === 'platform_staff' ? 'BallotBox Platform Staff' : 'BallotBox Administrator',
        link, branding,
      });
      emailSent = true;
    } catch {
      // Keep the corrected address and return the new one-time link for a safe manual share.
    }
    await logAudit({
      actor: actor.email, actorId: actor.id, action: 'admin.invite.email_correct',
      organisationId, targetType: 'admin', targetId: adminId,
      meta: { previousEmail: target.email, newEmail: parsed.email, emailSent },
    });
    revalidatePath('/admin/admins');
    revalidatePath('/admin/organisations');
    return {
      message: emailSent
        ? `Email updated to ${parsed.email}. A new setup link has been sent; all earlier unused links are invalid.`
        : `Email updated to ${parsed.email}, but delivery failed. The new setup link is available below; all earlier unused links are invalid.`,
      link,
    };
  });
}

/** Any admin changes their own password. Signs every session out, including this one. */
export async function changeOwnPassword(_p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireAdminAction();
    const [row] = await getDb()
      .select({ passwordHash: admins.passwordHash })
      .from(admins)
      .where(eq(admins.id, user.id))
      .limit(1);
    const current = String(fd.get('current') ?? '');
    if (!row || !(await bcrypt.compare(current, row.passwordHash))) {
      throw new AppError('Current password is incorrect.');
    }
    const next = passwordSchema.parse(fd.get('password'));
    if (next === current) throw new AppError('Choose a password different from the current one.');
    await getDb()
      .update(admins)
      .set({ passwordHash: await bcrypt.hash(next, 12), sessionVersion: sql`${admins.sessionVersion} + 1` })
      .where(eq(admins.id, user.id));
    await logAudit({ actor: user.email, action: 'admin.change_password' });
    await signOut({ redirectTo: '/?changed=1' });
  });
}
