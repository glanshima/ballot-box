import { asc, eq } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { HelpTip } from '@/components/HelpTip';
import { PasswordInput } from '@/components/PasswordInput';
import { changeOwnPassword } from '@/lib/actions/admins';
import { isSuper, requireAdminPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { platformAdminRoleAssignments, platformRoles } from '@/lib/db/schema';

export const metadata = { title: 'Account' };

export default async function Account() {
  const user = await requireAdminPage();
  const staffRoles = user.role === 'platform_staff'
    ? await getDb().select({ name: platformRoles.name }).from(platformAdminRoleAssignments)
      .innerJoin(platformRoles, eq(platformRoles.id, platformAdminRoleAssignments.roleId))
      .where(eq(platformAdminRoleAssignments.adminId, user.id)).orderBy(asc(platformRoles.name))
    : [];
  const displayRole = isSuper(user) ? 'Administrator'
    : user.role === 'platform_staff' ? staffRoles.map((role) => `Admin - ${role.name}`).join(', ') || 'Platform Staff'
    : 'Admin';
  return (
    <div className="max-w-md space-y-4">
      <div className="flex items-center gap-2"><h1 className="text-2xl font-bold">Account</h1><HelpTip label="Account security">This page changes the password for the signed-in account. It does not change another administrator&apos;s credentials or account permissions.</HelpTip></div>
      <p className="text-sm text-slate-700">{user.email} · {displayRole}</p>
      <ActionForm action={changeOwnPassword} className="card space-y-3" submitLabel="Change password">
        <div><div className="mb-1 flex items-center gap-2"><label className="label">Current password</label><HelpTip label="Current password">Enter the password you currently use to sign in. If you cannot sign in, use the Forgot password process instead.</HelpTip></div><PasswordInput name="current" toggleLabel="current password" required autoComplete="current-password" /></div>
        <div><div className="mb-1 flex items-center gap-2"><label className="label">New password (min 12 characters)</label><HelpTip label="New password">Choose a new password of at least 12 characters that you do not use on another service. Saving it signs out all active devices, including this one.</HelpTip></div><PasswordInput name="password" toggleLabel="new password" required minLength={12} autoComplete="new-password" /></div>
      </ActionForm>
      <p className="hint">Changing your password signs out every device, including this one.</p>
      <p className="hint">Forgot your password? Sign out and use “Forgot password?” on the sign-in page.</p>
    </div>
  );
}
