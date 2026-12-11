import { asc, eq, isNull } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { createElectionAccount } from '@/lib/actions/admins';
import { assignLegacyElection, createOrganisation, setSystemAdminOrganisation } from '@/lib/actions/organisations';
import { isSuper, requireAdminPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, admins, elections, organisations } from '@/lib/db/schema';

export const metadata = { title: 'Organisations' };

export default async function OrganisationsPage() {
  const user = await requireAdminPage();
  const superAdmin = isSuper(user);
  const db = getDb();
  const [allOrgs, systemAdmins, assignments, unassignedElections] = await Promise.all([
    db.select().from(organisations).orderBy(asc(organisations.name)),
    db.select({ id: admins.id, name: admins.name, email: admins.email, status: admins.accountStatus }).from(admins).where(eq(admins.role, 'system_admin')).orderBy(asc(admins.name)),
    db.select({ adminId: adminOrganisationAssignments.adminId, organisationId: adminOrganisationAssignments.organisationId, status: adminOrganisationAssignments.status })
      .from(adminOrganisationAssignments),
    db.select({ id: elections.id, title: elections.title }).from(elections).where(isNull(elections.organisationId)).orderBy(asc(elections.title)),
  ]);
  const orgs = superAdmin ? allOrgs : user.role === 'system_admin'
    ? allOrgs.filter((org) => assignments.some((item) => item.adminId === user.id && item.organisationId === org.id && item.status === 'active'))
    : [];
  if (!superAdmin && user.role !== 'system_admin') redirect('/admin');
  const assigned = new Set(assignments.filter((item) => item.status === 'active').map((item) => `${item.adminId}:${item.organisationId}`));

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
            <div>
              <h4 className="mb-2 text-sm font-semibold text-slate-800">System Admin access</h4>
              {superAdmin && (systemAdmins.length === 0 ? <p className="text-sm text-slate-600">Create a System Admin on the Admins page first.</p> : (
                <ul className="divide-y divide-slate-100">
                  {systemAdmins.map((account) => {
                    const hasAccess = assigned.has(`${account.id}:${org.id}`);
                    return <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="text-sm text-slate-700">{account.name} <span className="text-slate-500">({account.email})</span></span>
                      <ActionForm action={setSystemAdminOrganisation} submitLabel={hasAccess ? 'Revoke access' : 'Assign access'} submitClass={hasAccess ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm'}>
                        <input type="hidden" name="adminId" value={account.id} /><input type="hidden" name="organisationId" value={org.id} /><input type="hidden" name="assigned" value={String(!hasAccess)} />
                      </ActionForm>
                    </li>;
                  })}
                </ul>
              ))}
            </div>
            <div>
              <h4 className="mb-2 text-sm font-semibold text-slate-800">Create election accounts</h4>
              <div className="grid gap-3 md:grid-cols-2">
                {(['election_manager', 'assistant_election_manager'] as const).map((role) => <ActionForm key={role} action={createElectionAccount.bind(null, org.id, role)} className="rounded-lg border border-slate-200 p-3" submitLabel={role === 'election_manager' ? 'Create Election Manager' : 'Create Assistant'} submitClass="btn btn-secondary btn-sm" shareLink={{ title: `${role === 'election_manager' ? 'Election Manager' : 'Assistant Election Manager'} setup`, message: `Complete your ${role === 'election_manager' ? 'Election Manager' : 'Assistant Election Manager'} account setup for ${org.name}. This one-time link expires in 30 minutes.`, emailField: 'email', organizationName: org.name, organizationEmail: org.contactEmail }}>
                  <p className="mb-2 text-sm font-semibold text-slate-800">{role === 'election_manager' ? 'Election Manager' : 'Assistant Election Manager'}</p>
                  <label className="label" htmlFor={`${role}-name-${org.id}`}>Name</label><input className="input mb-2" id={`${role}-name-${org.id}`} name="name" required maxLength={100} />
                  <label className="label" htmlFor={`${role}-email-${org.id}`}>Email</label><input className="input mb-3" id={`${role}-email-${org.id}`} name="email" type="email" required />
                </ActionForm>)}
              </div>
              <p className="hint mt-2">Each account receives a single-use setup link. Assign Election Managers to individual elections below.</p>
            </div>
          </article>
        ))}
      </section>

      {superAdmin && <section className="card">
        <h2 className="font-bold text-slate-900">Legacy elections without an organisation ({unassignedElections.length})</h2>
        <p className="hint mt-1">These remain available to Super Admins only until you assign each election to the correct organisation.</p>
        {unassignedElections.length > 0 && orgs.length === 0 ? <p className="mt-4 text-sm text-slate-600">Create an organisation before assigning elections.</p> : (
          <ul className="mt-3 divide-y divide-slate-100">
            {unassignedElections.map((election) => <li key={election.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="text-sm font-medium text-slate-800">{election.title}</span>
              {orgs.length > 0 && <ActionForm action={assignLegacyElection} className="flex flex-wrap items-end gap-2" submitLabel="Assign" submitClass="btn btn-primary btn-sm">
                <input type="hidden" name="electionId" value={election.id} />
                <div><label className="sr-only" htmlFor={`org-${election.id}`}>Organisation for {election.title}</label><select className="input min-w-52" id={`org-${election.id}`} name="organisationId" required defaultValue=""><option value="" disabled>Select organisation</option>{orgs.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></div>
              </ActionForm>}
            </li>)}
          </ul>
        )}
      </section>}
    </div>
  );
}
