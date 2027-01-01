import { asc, eq, ilike } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { HelpTip } from '@/components/HelpTip';
import { createAdmin, issueAdminResetLink, resendAdminInvite, setAdminActive, updatePendingAdminEmail } from '@/lib/actions/admins';
import { setSystemAdminOrganisation } from '@/lib/actions/organisations';
import { requireSuperPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, admins, organisations } from '@/lib/db/schema';

export const metadata = { title: 'Admins' };

export default async function AdminsPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  await requireSuperPage();
  const params = await searchParams;
  const reviewEmail = params.email?.trim() ?? ''; 
  const db = getDb();
  const [list, availableOrganisations, organisationRows] = await Promise.all([
    reviewEmail ? db.select({ id: admins.id, name: admins.name, email: admins.email, accountStatus: admins.accountStatus, role: admins.role }).from(admins).where(ilike(admins.email, reviewEmail)).orderBy(asc(admins.name)) : db.select({ id: admins.id, name: admins.name, email: admins.email, accountStatus: admins.accountStatus, role: admins.role }).from(admins).where(eq(admins.role, 'system_admin')).orderBy(asc(admins.name)),
    db.select({ id: organisations.id, name: organisations.name }).from(organisations).orderBy(asc(organisations.name)),
    db.select({ adminId: adminOrganisationAssignments.adminId, organisationId: adminOrganisationAssignments.organisationId, name: organisations.name })
      .from(adminOrganisationAssignments)
      .innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
      .where(eq(adminOrganisationAssignments.status, 'active')),
  ]);
  const soleOrganisation = availableOrganisations.length === 1 ? availableOrganisations[0] : null;
  const organisationNames = new Map<string, string[]>();
  const assignedOrganisationIds = new Map<string, Set<string>>();
  for (const row of organisationRows) {
    organisationNames.set(row.adminId, [...(organisationNames.get(row.adminId) ?? []), row.name]);
    const ids = assignedOrganisationIds.get(row.adminId) ?? new Set<string>();
    ids.add(row.organisationId);
    assignedOrganisationIds.set(row.adminId, ids);
  }


  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Admins</h1>
        <p className="mt-1 text-sm text-slate-600">
          Create and manage System Admin accounts. System Admins create Election Manager and Assistant Election Manager accounts for their organisations.
        </p>
        {reviewEmail && <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">Duplicate review: {reviewEmail}</p>
          <p className="mt-1">Compare this existing account with the organisation application before deciding how to resolve the match.</p>
          <a className="mt-2 inline-block font-semibold underline" href="/admin/admins">Show all System Admins</a>
        </div>}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section className="card lg:col-span-5">
          <div className="mb-3 flex items-center gap-2"><h2 className="font-bold text-slate-900">Create a System Admin</h2><HelpTip label="Create a System Admin">This creates a platform-level account and sends a one-time setup link. Assign only the organisation the person is authorised to administer. The recipient must complete setup before signing in.</HelpTip></div>
          <ActionForm
            action={createAdmin}
            className="space-y-3.5"
            submitLabel="Create admin & send setup link"
            resetOnSuccess
            shareLink={{ title: 'BallotBox System Admin setup', message: 'Complete your BallotBox System Admin account setup. This one-time link expires in 30 minutes.', emailField: 'email' }}
          >
            <div>
              <label htmlFor="admin-name" className="label">Name *</label>
              <input id="admin-name" name="name" className="input" required maxLength={100} autoComplete="off" />
            </div>
            <div>
              <label htmlFor="admin-email" className="label">Email *</label>
              <input id="admin-email" name="email" type="email" className="input" required autoComplete="off" />
            </div>
            <div>
              <div className="mb-1 flex items-center gap-2"><label htmlFor="admin-organisation" className="label">Initial organisation *</label><HelpTip label="Initial organisation">The System Admin starts with access to this organisation. Additional organisation access is controlled separately; choose the correct organisation before sending the invitation.</HelpTip></div>
              {soleOrganisation ? (
                <>
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">{soleOrganisation.name}</p>
                  <input type="hidden" name="organisationId" value={soleOrganisation.id} />
                </>
              ) : availableOrganisations.length > 1 ? (
                <select id="admin-organisation" name="organisationId" className="input" required defaultValue="">
                  <option value="" disabled>Select an organisation</option>
                  {availableOrganisations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
                </select>
              ) : (
                <p className="hint mt-1">Create an organisation before creating a System Admin.</p>
              )}
            </div>
          </ActionForm>
          <p className="hint mt-3">
            The setup link is emailed to the address entered above after the account is created. It is valid for 30 minutes and can only be used once. Copy or share the link below if email delivery is unavailable.
          </p>
          <p className="hint">
            System Admins can access only the organisations assigned to them.
          </p>
        </section>

        <section className="card lg:col-span-7">
          <div className="mb-3 flex items-center gap-2"><h2 className="font-bold text-slate-900">System Admins ({list.length})</h2><HelpTip label="System Admin account list">Review each account&apos;s status and assigned organisations before changing access. Deactivation blocks sign-in; it does not delete the account or its audit history.</HelpTip></div>
          {list.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center text-sm text-slate-600">
              No System Admin accounts yet. Create one using the form.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {list.map((a) => (
                <li key={a.id} className="py-4 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{a.name}</span>
                        <StatusBadge value={a.accountStatus} />
                      </div>
                      <p className="mt-1 text-xs text-slate-500">Organisations: {organisationNames.get(a.id)?.join(', ') || 'None assigned'}</p>
                    </div>

                    <div className="flex items-center gap-2"><HelpTip label="Activate or deactivate account">Deactivation prevents this account from signing in. Reactivation restores access subject to its organisation assignments. Confirm the account and assignments before changing status.</HelpTip><ActionForm
                      action={setAdminActive.bind(null, a.id, a.accountStatus !== 'active')}
                      submitLabel={a.accountStatus === 'active' ? 'Deactivate' : 'Activate'}
                      submitClass="btn btn-secondary btn-sm"
                    /></div>
                  </div>

                  {a.role === 'system_admin' && <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                    <summary className="cursor-pointer text-xs font-semibold text-indigo-700">Assign this existing account to another organisation</summary>
                    <p className="mt-2 text-xs text-slate-600">Use this when the same person is already registered with BallotBox. This links the existing account to another organisation; it does not create a second account, change the email or password, or affect existing organisation assignments.</p>
                    {availableOrganisations.filter((org) => !assignedOrganisationIds.get(a.id)?.has(org.id)).length === 0
                      ? <p className="mt-2 text-xs text-slate-500">This account is already assigned to every available organisation.</p>
                      : <ActionForm action={setSystemAdminOrganisation} className="mt-3 flex flex-wrap items-end gap-2" submitLabel="Assign existing account" submitClass="btn btn-primary btn-sm" confirm={`Assign ${a.name} (${a.email}) as a System Admin in the selected organisation? This does not change their access elsewhere.`}>
                        <input type="hidden" name="adminId" value={a.id} />
                        <input type="hidden" name="assigned" value="true" />
                        <div className="min-w-56 flex-1">
                          <label className="label" htmlFor={`admin-existing-org-${a.id}`}>Additional organisation</label>
                          <select className="input" id={`admin-existing-org-${a.id}`} name="organisationId" required defaultValue="">
                            <option value="" disabled>Select an organisation</option>
                            {availableOrganisations.filter((org) => !assignedOrganisationIds.get(a.id)?.has(org.id)).map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
                          </select>
                        </div>
                      </ActionForm>}
                  </details>}

                  {a.accountStatus === 'invitation_pending' && (
                    <div className="mt-3 space-y-3">
                      <details className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                        <summary className="cursor-pointer text-xs font-semibold text-indigo-700">Correct invitation email</summary><p className="mt-2 text-xs text-slate-600">Changing the address invalidates earlier unused setup links and sends a new link to the corrected address.</p>
                        <ActionForm action={updatePendingAdminEmail.bind(null, a.id)} className="mt-2 flex flex-wrap items-end gap-2"
                          submitLabel="Update email & send new link" submitClass="btn btn-primary btn-sm"
                          shareLink={{ title: 'Ballot Box administrator setup', message: 'Use this new one-time link to complete your Ballot Box administrator account setup. Any earlier unused setup link has been invalidated.', emailField: 'email' }}>
                          <div className="min-w-56 flex-1">
                            <label className="label" htmlFor={`pending-admin-email-${a.id}`}>Correct email address</label>
                            <input className="input" id={`pending-admin-email-${a.id}`} name="email" type="email" required maxLength={254} defaultValue={a.email} />
                          </div>
                        </ActionForm>
                      </details>
                      <ActionForm action={resendAdminInvite.bind(null, a.id)} submitLabel="Resend setup link" submitClass="btn btn-secondary btn-sm"
                        shareLink={{ title: 'Ballot Box administrator setup', message: 'Use this new one-time link to complete your Ballot Box administrator account setup. Any earlier unused setup link has been invalidated.', email: a.email }} />
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-start gap-2">
                    <details className="group rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                      <summary className="cursor-pointer text-xs font-semibold text-indigo-700 hover:text-indigo-900">
                        Reset password
                      </summary><p className="mt-2 text-xs text-slate-600">Create a one-time reset link for this account. Share it only with the account owner; it expires after 30 minutes.</p>
                      <ActionForm
                        action={issueAdminResetLink.bind(null, a.id, 'reset')}
                        className="mt-2"
                        submitLabel="Create reset link"
                        submitClass="btn btn-primary btn-sm"
                        shareLink={{ title: 'BallotBox password reset', message: 'Use this one-time link to reset your BallotBox password. It expires in 30 minutes.', email: a.email }}
                      />
                    </details>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="hint">The last active super admin cannot be deactivated or demoted.</p>
        </section>
      </div>
    </div>
  );
}
