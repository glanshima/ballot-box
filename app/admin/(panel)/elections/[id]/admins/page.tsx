import { eq } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { setElectionAdmins } from '@/lib/actions/elections';
import { requireSuperPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { admins, electionAdmins } from '@/lib/db/schema';
import { HelpTip } from '@/components/HelpTip';

export const metadata = { title: 'Election admins' };

export default async function ElectionAdminsTab({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireSuperPage();
  const db = getDb();
  const all = await db.select().from(admins).orderBy(admins.name);
  const assigned = new Set((await db.select({ a: electionAdmins.adminId }).from(electionAdmins).where(eq(electionAdmins.electionId, id))).map((r) => r.a));

  return (
    <section className="card max-w-xl">
      <div className="mb-1 flex items-center gap-2"><h2 className="font-semibold">Who can manage this election</h2><HelpTip label="Election manager assignments">Assigned managers can edit draft setup, review results, resolve position ties, and publish a resolved position outcome. Election-wide publication and public visibility remain super-admin controls. Access-code distribution is granted separately on the Access tab.</HelpTip></div>
      <p className="mb-4 text-sm text-slate-700">
        Assigned election managers can edit draft setup and review results. They can approve and publish resolved position outcomes. The super admin still controls election-wide publication and public visibility.
      </p>
      {all.length === 0 ? <p className="text-sm text-slate-700">No admins exist yet. Create them on the Admins page.</p> : (
        <ActionForm action={setElectionAdmins.bind(null, id)} className="form-stack" submitLabel="Save assignments" submitClass="btn btn-primary sticky-bar w-full sm:w-auto">
          {all.map((a) => (
            <label key={a.id} className="flex min-h-14 items-start gap-3 rounded-control border border-slate-200 p-3 text-sm sm:items-center">
              <input type="checkbox" name="adminIds" value={a.id} defaultChecked={assigned.has(a.id)} className="mt-0.5 h-6 w-6 shrink-0 accent-indigo-700 sm:mt-0" />
              <span className="min-w-0"><span className="block font-semibold text-slate-900">{a.name}{!a.isActive && <span className="ml-2 font-normal text-amber-800">Deactivated</span>}</span><span className="block break-all text-slate-600">{a.email}</span></span>
            </label>
          ))}
        </ActionForm>
      )}
    </section>
  );
}
