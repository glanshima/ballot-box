import { asc, isNull } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { ElectionFields } from '@/components/ElectionFields';
import { OrganisationDepartmentSelector } from '@/components/OrganisationDepartmentSelector';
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
    db.select({ id: departments.id, organisationId: departments.organisationId, name: departments.name }).from(departments).where(isNull(departments.archivedAt)).orderBy(asc(departments.name)),
  ]);
  const list = (await Promise.all(orgs.map(async (org) => await hasOrganisationPermission(user, org.id, 'organisation.elections.create') ? org : null))).filter((org): org is NonNullable<typeof org> => org !== null);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4 text-2xl font-bold">New election or poll</h1>
      <ActionForm action={createElection} className="card space-y-6" submitLabel="Create election">
        <OrganisationDepartmentSelector organisations={list} departments={departmentRows} />
        <ElectionFields canSetLive />
      </ActionForm>
    </div>
  );
}
