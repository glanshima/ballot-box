import { asc, eq } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { createPlatformStaff, resendAdminInvite, setPlatformStaffActive, updatePlatformStaffRole } from '@/lib/actions/admins';
import { requireSuperPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { admins, platformAdminRoleAssignments, platformRoles } from '@/lib/db/schema';

export const metadata = { title: 'Platform Staff' };

export default async function PlatformStaffPage() {
  await requireSuperPage();
  const db = getDb();
  const [roles, staff, assignments] = await Promise.all([
    db.select().from(platformRoles).where(eq(platformRoles.isActive, true)).orderBy(asc(platformRoles.name)),
    db.select().from(admins).where(eq(admins.role, 'platform_staff')).orderBy(asc(admins.name)),
    db.select({
      adminId: platformAdminRoleAssignments.adminId,
      roleKey: platformRoles.roleKey,
      roleName: platformRoles.name,
    }).from(platformAdminRoleAssignments)
      .innerJoin(platformRoles, eq(platformRoles.id, platformAdminRoleAssignments.roleId)),
  ]);
  const assigned = new Map<string, { roleKey: string; roleName: string }[]>();
  for (const row of assignments) assigned.set(row.adminId, [...(assigned.get(row.adminId) ?? []), { roleKey: row.roleKey, roleName: row.roleName }]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Platform Staff</h1>
        <p className="mt-1 text-sm text-slate-600">Create and manage platform staff separately from organisation System Admins. Only the Administrator can manage these accounts and their roles.</p>
      </header>

      <section className="card space-y-3">
        <h2 className="font-bold text-slate-900">Invite platform staff</h2>
        <ActionForm action={createPlatformStaff} className="grid gap-3 sm:grid-cols-2" submitLabel="Create staff account and send setup link"
          shareLink={{ title: 'BallotBox platform staff setup', message: 'Complete your BallotBox platform staff account setup. This one-time link expires in 30 minutes.', emailField: 'email' }}>
          <label className="label">Full name<input className="input" name="name" required maxLength={100} /></label>
          <label className="label">Email<input className="input" name="email" type="email" required maxLength={254} /></label>
          <label className="label sm:col-span-2">Platform roles (you can select more than one)
            <select className="input" name="roleKeys" required multiple size={Math.min(roles.length, 5)}>
              
              {roles.map((role) => <option key={role.id} value={role.roleKey}>Admin - {role.name}</option>)}
            </select>
          </label>
        </ActionForm>
        <p className="hint">Staff receive a one-time setup link. They cannot create or promote another Administrator.</p>
      </section>

      <section className="card space-y-3">
        <h2 className="font-bold text-slate-900">Platform staff accounts ({staff.length})</h2>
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
                    {['active', 'suspended'].includes(person.accountStatus) && <ActionForm action={updatePlatformStaffRole.bind(null, person.id)} className="flex flex-wrap items-end gap-2" submitLabel="Update roles" submitClass="btn btn-secondary btn-sm">
                      <label className="label flex-1">Change platform roles
                        <select className="input" name="roleKeys" required multiple size={Math.min(roles.length, 5)} defaultValue={currentRoles.map((role) => role.roleKey)}>
                          {roles.map((role) => <option key={role.id} value={role.roleKey}>Admin - {role.name}</option>)}
                        </select>
                      </label>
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
