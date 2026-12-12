import { asc, eq, isNull } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { ImageUploader } from '@/components/ImageUploader';
import { OrganisationTabs } from '@/components/OrganisationTabs';
import { StatusBadge } from '@/components/StatusBadge';
import { createElectionAccount, resendAdminInvite } from '@/lib/actions/admins';
import { assignLegacyElectionsBulk, createDepartment, createOrganisation, renameDepartment, saveDepartmentBranding, saveOrganisationBranding, setDelegatedAccountOrganisationAccess, setSystemAdminOrganisation } from '@/lib/actions/organisations';
import { isSuper, requireAdminPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, admins, departments, elections, organisations } from '@/lib/db/schema';

export const metadata = { title: 'Organisations' };

export default async function OrganisationsPage() {
  const user = await requireAdminPage();
  const superAdmin = isSuper(user);
  const db = getDb();
  const [allOrgs, systemAdmins, assignments, unassignedElections, allDepartments, delegatedAccounts] = await Promise.all([
    db.select().from(organisations).orderBy(asc(organisations.name)),
    db.select({ id: admins.id, name: admins.name, email: admins.email, status: admins.accountStatus }).from(admins).where(eq(admins.role, 'system_admin')).orderBy(asc(admins.name)),
    db.select({ adminId: adminOrganisationAssignments.adminId, organisationId: adminOrganisationAssignments.organisationId, status: adminOrganisationAssignments.status })
      .from(adminOrganisationAssignments),
    db.select({ id: elections.id, title: elections.title }).from(elections).where(isNull(elections.organisationId)).orderBy(asc(elections.title)),
    db.select().from(departments).orderBy(asc(departments.name)),
    db.select({ id: admins.id, name: admins.name, email: admins.email, role: admins.role, accountStatus: admins.accountStatus, organisationId: adminOrganisationAssignments.organisationId })
      .from(admins).innerJoin(adminOrganisationAssignments, eq(adminOrganisationAssignments.adminId, admins.id))
      .orderBy(asc(admins.name)),
  ]);
  const orgs = superAdmin ? allOrgs : user.role === 'system_admin'
    ? allOrgs.filter((org) => assignments.some((item) => item.adminId === user.id && item.organisationId === org.id && item.status === 'active'))
    : [];
  if (!superAdmin && user.role !== 'system_admin') redirect('/admin');
  const assigned = new Set(assignments.filter((item) => item.status === 'active').map((item) => `${item.adminId}:${item.organisationId}`));
  const activeOrganisations = orgs.filter((org) => org.status === 'active');

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Organisations</h1>
        <p className="mt-1 text-sm text-slate-600">Create tenant boundaries, assign System Admins, and explicitly map legacy elections before delegated access is enabled.</p>
      </header>

      {superAdmin && <section className="card max-w-2xl">
        <h2 className="mb-3 font-bold text-slate-900">Create an organisation</h2>
        <ActionForm action={createOrganisation} className="flex flex-wrap items-end gap-3" submitLabel="Create organisation" resetOnSuccess>
          <div className="min-w-64 flex-1"><label className="label" htmlFor="organisation-name">Name</label><input className="input" id="organisation-name" name="name" required maxLength={120} /></div>
        </ActionForm>
        <p className="hint mt-2">The URL slug is generated from the name and must be unique.</p>
      </section>}

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">Organisations ({orgs.length})</h2>
        {orgs.length === 0 ? <p className="card text-sm text-slate-600">No organisations created yet.</p> : orgs.map((org) => (
          <article className="card space-y-4" key={org.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="font-semibold text-slate-900">{org.name}</h3><p className="text-xs text-slate-500">/{org.slug}</p></div>
              <StatusBadge value={org.status} />
            </div>
            <OrganisationTabs
              identity={<>{identity}</>}
              departments={<>{dept}</>}
              access={<>{access}{accounts}</>}
              lifecycle={<><div className="rounded-xl border border-slate-200 p-4">
              <h4 className="font-semibold text-slate-800">Organisation status</h4>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <StatusBadge value={org.status} />
                <span className="text-xs text-slate-500">Organisation ID: {org.id}</span>
              </div>
              <p className="mt-3 text-sm text-slate-600">Lifecycle changes are being kept separate from branding and account permissions. Existing status values and access rules must be preserved when lifecycle controls are introduced.</p>
            </div></>}
/>
          </article>
        ))}
      </section>

      {superAdmin && <section className="card">
        <h2 className="font-bold text-slate-900">Legacy elections without an organisation ({unassignedElections.length})</h2>
        <p className="hint mt-1">These records remain unassigned until a Super Admin places them in the correct organisation. Select multiple records to assign them together.</p>
        {unassignedElections.length > 0 && activeOrganisations.length === 0 ? <p className="mt-4 text-sm text-slate-600">Create an organisation before assigning elections.</p> : unassignedElections.length > 0 ? (
          <ActionForm action={assignLegacyElectionsBulk} className="mt-3 space-y-3" submitLabel="Assign selected elections" submitClass="btn btn-primary">
            <div className="max-h-80 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
              {unassignedElections.map((election) => <label key={election.id} className="flex items-start gap-2 text-sm text-slate-800">
                <input className="mt-1" type="checkbox" name="electionIds" value={election.id} />
                <span>{election.title}</span>
              </label>)}
            </div>
            <div className="max-w-md">
              <label className="label" htmlFor="legacy-bulk-organisation">Destination organisation</label>
              <select className="input" id="legacy-bulk-organisation" name="organisationId" required defaultValue="">
                <option value="" disabled>Select organisation</option>
                {activeOrganisations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
              </select>
            </div>
            <p className="hint">The assignment is all-or-nothing. If any selected election has already been assigned, none of the selected records will be changed.</p>
          </ActionForm>
        ) : <p className="hint mt-3">There are no unassigned legacy elections.</p>}
      </section>}
    </div>
  );
}
