'use server';

import bcrypt from 'bcryptjs';
import { and, eq, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { signOut } from '@/auth';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { isLastActiveSuperAdmin } from '@/lib/admin-guards';
import { logAudit } from '@/lib/audit';
import { hasOrganisationPermission, requireAdminAction, requireOrganisationAction, requireSuperAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { isUuid } from '@/lib/db/queries';
import { adminOrganisationAssignments, admins, organisations } from '@/lib/db/schema';
import { appUrl } from '@/lib/env';
import { issuePasswordToken, type PasswordTokenPurpose } from '@/lib/password-tokens';
import { generateToken } from '@/lib/tokens';
import { adminCreateSchema, passwordSchema } from '@/lib/validators';
import { sendAdminSetupEmail } from '@/lib/email';

const resetLink = (raw: string) => `${appUrl()}/admin/reset?token=${encodeURIComponent(raw)}`;

/** Super Admin creates a System Admin; access starts only after the one-time invitation is redeemed. */
export async function createAdmin(_p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    const v = adminCreateSchema.parse({ name: getStr(fd, 'name'), email: getStr(fd, 'email') });
    const res = await getDb()
      .insert(admins)
      .values({
        name: v.name,
        email: v.email,
        role: 'system_admin',
        accountStatus: 'invitation_pending',
        isActive: true,
        // Unusable until the invite link is used: nobody ever knows this value.
        passwordHash: await bcrypt.hash(generateToken(), 12),
      })
      .onConflictDoNothing()
      .returning({ id: admins.id });
    if (res.length === 0) throw new AppError('An admin with that email already exists.');
    const adminId = res[0]!.id;
    const raw = await issuePasswordToken(adminId, 'invite');
    const link = resetLink(raw);
    let emailSent = false;
    try {
      await sendAdminSetupEmail({ to: v.email, name: v.name, roleLabel: 'System Admin', link });
      emailSent = true;
    } catch {
      // Account creation remains successful; the creator still receives a safe copy/share fallback link.
    }
    await logAudit({ actor: user.email, action: 'admin.invite', meta: { adminId, emailSent } });
    revalidatePath('/admin/admins');
    return { message: emailSent
      ? `System Admin created. The setup link was emailed directly to ${v.email}. You can also copy or share it below. The link expires in 30 minutes.`
      : `System Admin created, but the setup email could not be delivered. Copy or share the one-time link below (valid for 30 minutes).`, link };
  });
}

/** System Admin provisions an EM or AEM inside an assigned organisation. */
export async function createElectionAccount(organisationId: string, role: 'election_manager' | 'assistant_election_manager', _p: ActionState, fd: FormData) {
  return run(async () => {
    const user = await requireOrganisationAction(organisationId, role === 'election_manager' ? 'organisation.accounts.create_em' : 'organisation.accounts.create_aem');
    const v = adminCreateSchema.parse({ name: getStr(fd, 'name'), email: getStr(fd, 'email') });
    const db = getDb();
    const [created] = await db.insert(admins).values({
      name: v.name,
      email: v.email,
      role,
      accountStatus: 'invitation_pending',
      isActive: true,
      passwordHash: await bcrypt.hash(generateToken(), 12),
    }).onConflictDoNothing().returning({ id: admins.id });
    if (!created) throw new AppError('An account with that email already exists.');
    await db.insert(adminOrganisationAssignments).values({ adminId: created.id, organisationId, assignedBy: user.id, status: 'active' });
    const [organisation] = await db.select({
      name: organisations.name,
      email: organisations.contactEmail,
      phone: organisations.contactPhone,
      address: organisations.address,
      logoUrl: organisations.logoUrl,
    }).from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    const raw = await issuePasswordToken(created.id, 'invite');
    const link = resetLink(raw);
    const roleLabel = role === 'election_manager' ? 'Election Manager' : 'Assistant Election Manager';
    let emailSent = false;
    try {
      await sendAdminSetupEmail({ to: v.email, name: v.name, roleLabel, link, branding: organisation ? { brandingMode: 'logos', brandingLeftLogoUrl: organisation.logoUrl, brandingOrgName: organisation.name, brandingOrgAddress: organisation.address, brandingOrgPhone: organisation.phone, brandingOrgEmail: organisation.email } : undefined });
      emailSent = true;
    } catch {
      // Keep the newly provisioned account and expose a copy/share fallback to its creator.
    }
    await logAudit({ actor: user.email, actorId: user.id, action: 'admin.invite', organisationId, targetType: 'admin', targetId: created.id, meta: { role, emailSent } });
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
    await getDb().update(admins).set({ isActive: active, accountStatus: active ? 'active' : 'deactivated', sessionVersion: sql`${admins.sessionVersion} + 1` }).where(eq(admins.id, adminId));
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
    if (user.role !== 'super_admin') {
      if (!['election_manager', 'assistant_election_manager'].includes(target.role)) throw new AppError('Only Super Admins can manage this account.');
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
