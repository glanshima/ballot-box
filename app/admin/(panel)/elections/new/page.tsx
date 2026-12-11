import { asc } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { ElectionFields } from '@/components/ElectionFields';
import { createElection } from '@/lib/actions/elections';
import { hasOrganisationPermission, requireAdminPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { departments, organisations } from '@/lib/db/schema';

export const metadata = { title: 'New election' };

export default async function NewElection() {
  const user = await requireAdminPage();
  const db = getDb();
  const [orgs, departmentRows] = await Promise.all([
    db.select({ id: organisations.id, name: organisations.name }).from(organisations).orderBy(asc(organisations.name)),
    db.select({ id: departments.id, organisationId: departments.organisationId, name: departments.name }).from(departments).orderBy(asc(departments.name)),
  ]);
  const list = (await Promise.all(orgs.map(async (org) => await hasOrganisationPermission(user, org.id, 'organisation.elections.create') ? org : null))).filter((org): org is NonNullable<typeof org> => org !== null);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4 text-2xl font-bold">New election or poll</h1>
      <ActionForm action={createElection} className="card space-y-6" submitLabel="Create election">
        <div><label className="label" htmlFor="organisationId">Organisation</label><select className="input" id="organisationId" name="organisationId" required defaultValue=""><option value="" disabled>Select organisation</option>{list.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select>{list.length === 0 && <p className="hint mt-1">{user.role === 'super_admin' ? 'Create an organisation before creating elections.' : 'No organisation assigned to your account allows election creation.'}</p>}</div>
        <div><label className="label" htmlFor="departmentId">Department (optional)</label><select className="input" id="departmentId" name="departmentId" defaultValue=""><option value="">Use organisation-wide branding</option>{departmentRows.filter((department) => list.some((org) => org.id === department.organisationId)).map((department) => <option key={department.id} value={department.id}>{list.find((org) => org.id === department.organisationId)?.name} — {department.name}</option>)}</select><p className="hint">The department can replace either logo independently. Unchanged logo positions inherit the organisation's logo.</p></div>
        <ElectionFields canSetLive />
      </ActionForm>
    </div>
  );
}
