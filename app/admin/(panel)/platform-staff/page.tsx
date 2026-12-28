import { asc, eq } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { HelpTip } from '@/components/HelpTip';
import { StatusBadge } from '@/components/StatusBadge';
import { createPlatformRole, createPlatformStaff, resendAdminInvite, setPlatformStaffActive, updatePlatformRole, updatePlatformStaffRole } from '@/lib/actions/admins';
import { PLATFORM_STAFF_PERMISSIONS } from '@/lib/permissions';
import { requireSuperPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { admins, platformAdminRoleAssignments, platformRoles } from '@/lib/db/schema';

export const metadata = { title: 'Platform Staff' };

export default async function PlatformStaffPage() {
  await requireSuperPage();
  const db = getDb();
  const [roles, staff, assignments] = await Promise.all([
    db.select().from(platformRoles).orderBy(asc(platformRoles.name)),
    db.select().from(admins).where(eq(admins.role, 'platform_staff')).orderBy(asc(admins.name)),
    db.select({
      adminId: platformAdminRoleAssignments.adminId,
      roleKey: platformRoles.roleKey,
      roleName: platformRoles.name,
    }).from(platformAdminRoleAssignments)
      .innerJoin(platformRoles, eq(platformRoles.id, platformAdminRoleAssignments.roleId)),
  ]);
  const { platformRolePermissions } = await import('@/lib/db/schema');
  const permissionRows = await db.select({ roleId: platformRolePermissions.roleId, permission: platformRolePermissions.permission }).from(platformRolePermissions);
  const rolePermissions = new Map<string, string[]>();
  for (const row of permissionRows) rolePermissions.set(row.roleId, [...(rolePermissions.get(row.roleId) ?? []), row.permission]);
  const activeRoles = roles.filter((role) => role.isActive);
  const assigned = new Map<string, { roleKey: string; roleName: string }[]>();
  for (const row of assignments) assigned.set(row.adminId, [...(assigned.get(row.adminId) ?? []), { roleKey: row.roleKey, roleName: row.roleName }]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Platform Staff</h1>
        <p className="mt-1 text-sm text-slate-600">Create and manage platform staff separately from organisation System Admins. Only the Administrator can manage these accounts and their roles.</p>
      </header>

      <section className="card space-y-3">
        <div className="flex items-center gap-2"><h2 className="font-bold text-slate-900">Invite platform staff</h2><HelpTip label="Platform staff invitations">Create a separate BallotBox staff identity, then assign only the platform responsibilities required. The invitation link is one-time and expires after 30 minutes. Organisation System Admin accounts are managed separately.</HelpTip></div>
        <ActionForm action={createPlatformStaff} className="grid gap-3 sm:grid-cols-2" submitLabel="Create staff account and send setup link"
          shareLink={{ title: 'BallotBox platform staff setup', message: 'Complete your BallotBox platform staff account setup. This one-time link expires in 30 minutes.', emailField: 'email' }}>
          <label className="label">Full name<input className="input" name="name" required maxLength={100} /></label>
          <label className="label">Email<input className="input" name="email" type="email" required maxLength={254} /></label>
          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="label inline-flex items-center gap-1">Assign platform roles <HelpTip label="Platform role assignment">A staff member may hold multiple roles. Select only the roles needed for their duties; permissions from assigned roles are combined. The Administrator remains the final authority and cannot be replaced by a platform staff role.</HelpTip></legend>
            <p className="hint">Select one or more roles. Staff can hold more than one role.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {activeRoles.map((role) => (
                <label key={role.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                  <input className="h-4 w-4 accent-blue-700" type="checkbox" name="roleKeys" value={role.roleKey} />
                  <span>Admin - {role.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </ActionForm>
        <p className="hint">Staff receive a one-time setup link. They cannot create or promote another Administrator.</p>
      </section>

      <section className="card space-y-3">
        <div className="flex items-center gap-2"><h2 className="font-bold text-slate-900">Platform staff accounts ({staff.length})</h2><HelpTip label="Platform staff account management">Role changes take effect immediately and invalidate the staff member’s existing sessions. At least one role must remain assigned. Suspended accounts cannot sign in; deactivated accounts cannot be reactivated here.</HelpTip></div>
        {staff.length === 0 ? <p className="hint">No platform staff accounts have been created.</p> : (
          <ul className="divide-y divide-slate-100">
            {staff.map((person) => {
              const currentRoles = assigned.get(person.id) ?? [];
              return (
                <li key={person.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{person.name}</p>
                      <p className="text-sm text-slate-600">{person.email}</p>
                      <p className="mt-1 text-xs text-slate-500">{currentRoles.length ? currentRoles.map((role) => `Admin - ${role.roleName}`).join(', ') : 'No role assigned'}</p>
                    </div>
                    <StatusBadge value={person.accountStatus} />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {['active', 'suspended'].includes(person.accountStatus) && <ActionForm action={updatePlatformStaffRole.bind(null, person.id)} className="space-y-3" submitLabel="Save role changes" submitClass="btn btn-secondary btn-sm" confirm="Save these platform role assignments? Removed roles will immediately lose their permissions, and the staff member will need to sign in again.">
                      <fieldset className="space-y-2">
                        <legend className="label inline-flex items-center gap-1">Manage role assignments <HelpTip label="Add or remove roles">Tick a role to add it and untick it to remove it. Save to apply the changes. Removed permissions take effect immediately and the staff member must sign in again.</HelpTip></legend>
                        <p className="hint">Tick a role to assign it. Untick a role to remove it. At least one role must remain assigned.</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {roles.map((role) => (
                            <label key={role.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                              <input className="h-4 w-4 accent-blue-700" type="checkbox" name="roleKeys" value={role.roleKey} defaultChecked={currentRoles.some((current) => current.roleKey === role.roleKey)} />
                              <span>Admin - {role.name}</span>
                              {currentRoles.some((current) => current.roleKey === role.roleKey) && <span className="ml-auto text-xs text-slate-500">Assigned</span>}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </ActionForm>}
                    {person.accountStatus === 'invitation_pending' ? <ActionForm action={resendAdminInvite.bind(null, person.id)}
                      submitLabel="Resend setup invitation" submitClass="btn btn-secondary btn-sm"
                      shareLink={{ title: 'BallotBox platform staff setup', message: 'Complete your BallotBox platform staff account setup. This one-time link expires in 30 minutes.', email: person.email }} />
                      : ['active', 'suspended'].includes(person.accountStatus) ? <ActionForm action={setPlatformStaffActive.bind(null, person.id, person.accountStatus === 'suspended')}
                        submitLabel={person.accountStatus === 'active' ? 'Suspend account' : 'Activate account'}
                        submitClass="btn btn-secondary btn-sm" /> : <p className="hint">This account is deactivated and cannot be reactivated.</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
