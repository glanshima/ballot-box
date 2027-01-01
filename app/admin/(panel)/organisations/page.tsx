import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { HelpTip } from '@/components/HelpTip';
import { ImageUploader } from '@/components/ImageUploader';
import { OrganisationTabs } from '@/components/OrganisationTabs';
import { OrganisationCreateForm } from '@/components/OrganisationCreateForm';
import { OrganisationDirectory } from '@/components/OrganisationDirectory';
import { LegacyElectionBulkAssignment } from '@/components/LegacyElectionBulkAssignment';
import { StatusBadge } from '@/components/StatusBadge';
import { createElectionAccount, resendAdminInvite, updatePendingAdminEmail } from '@/lib/actions/admins';
import { assignLegacyElectionsBulk, createDepartment, createOrganisation, renameDepartment, saveDepartmentBranding, saveOrganisationBranding, setDelegatedAccountOrganisationAccess, setOrganisationStatus, setSystemAdminOrganisation, setDepartmentArchived } from '@/lib/actions/organisations';
import { hasPlatformPermission, isSuper, requireAdminPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, admins, auditLog, departments, elections, organisations } from '@/lib/db/schema';

export const metadata = { title: 'Organisations' };

export default async function OrganisationsPage() {
  const user = await requireAdminPage();
  const superAdmin = isSuper(user);
  const db = getDb();
  const hasTenantSystemAdminAssignment = !superAdmin && (await db.select({ adminId: adminOrganisationAssignments.adminId }).from(adminOrganisationAssignments)
    .where(and(eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.role, 'system_admin'), eq(adminOrganisationAssignments.status, 'active'))).limit(1)).length > 0;
  if (user.role === 'platform_staff' && !hasTenantSystemAdminAssignment) {
    if (!(await hasPlatformPermission(user, 'platform.organisations.view'))) redirect('/admin/access-denied?reason=permission');
    const directory = await db.select({
      id: organisations.id, name: organisations.name, slug: organisations.slug,
      status: organisations.status, createdAt: organisations.createdAt,
    }).from(organisations).orderBy(asc(organisations.name));
    return (
      <div className="space-y-6">
        <header>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Organisation directory</h1>
          <p className="mt-1 text-sm text-slate-600">Read-only platform directory. Organisation identity, accounts, branding and lifecycle changes remain Administrator-only.</p>
        </header>
        <section className="card space-y-3">
          {directory.length === 0 ? <p className="hint">No organisations are registered.</p> : (
            <ul className="divide-y divide-slate-100">
              {directory.map((organisation) => (
                <li key={organisation.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                  <div><p className="font-semibold text-slate-900">{organisation.name}</p><p className="text-xs text-slate-500">{organisation.slug}</p></div>
                  <StatusBadge value={organisation.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }
  const [allOrgs, systemAdmins, assignments, unassignedElections, allDepartments, delegatedAccounts, assignmentEvents] = await Promise.all([
    db.select().from(organisations).orderBy(asc(organisations.name)),
    db.select({ id: admins.id, name: admins.name, email: admins.email, status: admins.accountStatus, isActive: admins.isActive, role: admins.role }).from(admins).orderBy(asc(admins.name)),
    db.select({ adminId: adminOrganisationAssignments.adminId, organisationId: adminOrganisationAssignments.organisationId, role: adminOrganisationAssignments.role, status: adminOrganisationAssignments.status, effectiveAt: adminOrganisationAssignments.effectiveAt, expiresAt: adminOrganisationAssignments.expiresAt })
      .from(adminOrganisationAssignments),
    db.select({ id: elections.id, title: elections.title }).from(elections).where(isNull(elections.organisationId)).orderBy(asc(elections.title)),
    db.select().from(departments).orderBy(asc(departments.name)),
    db.select({ id: admins.id, name: admins.name, email: admins.email, role: adminOrganisationAssignments.role, accountStatus: admins.accountStatus, organisationId: adminOrganisationAssignments.organisationId })
      .from(admins).innerJoin(adminOrganisationAssignments, eq(adminOrganisationAssignments.adminId, admins.id))
      .orderBy(asc(admins.name)),
    db.select({ id: auditLog.id, organisationId: auditLog.organisationId, actor: auditLog.actor, action: auditLog.action, targetId: auditLog.targetId, meta: auditLog.meta, createdAt: auditLog.createdAt })
      .from(auditLog).where(inArray(auditLog.action, ['organisation.admin.assign', 'organisation.admin.revoke', 'organisation.delegated_account.assign', 'organisation.delegated_account.revoke']))
      .orderBy(desc(auditLog.createdAt)).limit(300),
  ]);
  const orgs = superAdmin ? allOrgs : allOrgs.filter((org) => assignments.some((item) => item.adminId === user.id && item.organisationId === org.id && item.role === 'system_admin' && item.status === 'active' && item.effectiveAt <= new Date() && (!item.expiresAt || item.expiresAt > new Date())));
  if (!superAdmin && orgs.length === 0) redirect('/admin');
  const assignmentNow = new Date();
  const assigned = new Set(assignments.filter((item) => item.status === 'active' && item.effectiveAt <= assignmentNow && (!item.expiresAt || item.expiresAt > assignmentNow)).map((item) => `${item.adminId}:${item.organisationId}`));
  const activeOrganisations = orgs.filter((org) => org.status === 'active');
  const eligibleOrganisationAdmins = systemAdmins.filter((account) => account.role !== 'super_admin' && account.status !== 'deactivated' && account.isActive);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Organisations</h1>
        <p className="mt-1 text-sm text-slate-600">Create tenant boundaries, assign System Admins, and explicitly map legacy elections before delegated access is enabled.</p>
      </header>

      {superAdmin && <section className="card max-w-2xl">
        <div className="mb-3 flex items-center gap-2"><h2 className="font-bold text-slate-900">Create an organisation</h2><HelpTip label="Create an organisation">Creates a separate organisation boundary for elections, departments, administrators and branding. Confirm the organisation name before creating it; the unique URL slug is generated from the name.</HelpTip></div>
        <OrganisationCreateForm action={createOrganisation} />
        <p className="hint mt-2">The URL slug is generated from the name and must be unique. The preview is indicative; the server remains authoritative.</p>
      </section>}

      <section className="space-y-4">
        <div className="flex items-center gap-2"><h2 className="text-lg font-bold text-slate-900">Organisations ({orgs.length})</h2><HelpTip label="Organisation directory">Expand an organisation to manage its identity, departments, access and lifecycle. Changes to organisation branding do not automatically overwrite branding snapshots already saved on existing elections.</HelpTip></div>
        {orgs.length === 0 ? <p className="card text-sm text-slate-600">No organisations created yet.</p> : <OrganisationDirectory items={orgs.map((org) => ({ id: org.id, name: org.name, slug: org.slug, status: org.status, content: (
          <div className="space-y-4">
            <OrganisationTabs identity={<div className="rounded-xl border border-slate-200 p-4">
              <div className="mb-3 flex items-center gap-2"><h4 className="text-sm font-semibold text-slate-800">Organisation identity and branding</h4><HelpTip label="Organisation identity and branding">These details provide defaults for the organisation. Existing elections may retain their own saved branding snapshot; update an election separately when its branding must change.</HelpTip></div>
              <ActionForm action={saveOrganisationBranding.bind(null, org.id)} className="space-y-3" submitLabel="Save organisation branding" warnUnsaved>
                <div><label className="label" htmlFor={`org-name-${org.id}`}>Organisation name</label><input className="input" id={`org-name-${org.id}`} name="name" required maxLength={120} defaultValue={org.name} /></div>
                <div><label className="label" htmlFor={`org-address-${org.id}`}>Address</label><textarea className="input" id={`org-address-${org.id}`} name="address" maxLength={300} defaultValue={org.address ?? ''} /></div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div><label className="label" htmlFor={`org-phone-${org.id}`}>Contact phone</label><input className="input" id={`org-phone-${org.id}`} name="phone" maxLength={40} defaultValue={org.contactPhone ?? ''} /></div>
                  <div><label className="label" htmlFor={`org-email-${org.id}`}>Contact email</label><input className="input" id={`org-email-${org.id}`} name="email" type="email" maxLength={254} defaultValue={org.contactEmail ?? ''} /></div>
                </div>
                <div><label className="label" htmlFor={`org-website-${org.id}`}>Website</label><input className="input" id={`org-website-${org.id}`} name="website" maxLength={200} defaultValue={org.brandingWebsite ?? ''} placeholder="https://example.org" /></div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div><label className="label" htmlFor={`org-mode-${org.id}`}>Default branding style</label><select className="input" id={`org-mode-${org.id}`} name="brandingMode" defaultValue={org.brandingMode}><option value="none">No branding</option><option value="banner">Banner</option><option value="logos">Logos</option><option value="letterhead">Letterhead</option></select></div>
                  <div><label className="label" htmlFor={`org-layout-${org.id}`}>Logo layout</label><select className="input" id={`org-layout-${org.id}`} name="brandingLogoLayout" defaultValue={org.brandingLogoLayout}><option value="left">Primary logo</option><option value="right">Secondary logo</option><option value="both">Both logos</option></select></div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ImageUploader kind="branding" organisationId={org.id} label="Organisation banner" hint="JPEG/PNG, minimum 1600 × 400 px." urlName="bannerUrl" pathName="bannerPath" clearName="clearBanner" initialUrl={org.brandingBannerUrl} initialPath={org.brandingBannerPath} />
                  <ImageUploader kind="branding" organisationId={org.id} label="Primary logo" hint="JPEG/PNG, minimum 120 × 60 px." urlName="primaryLogoUrl" pathName="primaryLogoPath" clearName="clearPrimary" initialUrl={org.logoUrl} initialPath={org.logoPath} previewFit="contain" />
                  <ImageUploader kind="branding" organisationId={org.id} label="Secondary logo" hint="JPEG/PNG, minimum 120 × 60 px." urlName="secondaryLogoUrl" pathName="secondaryLogoPath" clearName="clearSecondary" initialUrl={org.secondaryLogoUrl} initialPath={org.secondaryLogoPath} previewFit="contain" />
                </div>
              </ActionForm>
            </div>} departments={<div className="rounded-xl border border-slate-200 p-4">
              <div className="mb-3 flex items-center gap-2"><h4 className="text-sm font-semibold text-slate-800">Departments</h4><HelpTip label="Departments">Departments organise elections within an organisation and may have their own logo overrides. Archiving prevents selection for new elections but preserves existing election history.</HelpTip></div>
              <ActionForm action={createDepartment.bind(null, org.id)} className="flex flex-wrap items-end gap-2" submitLabel="Add department" submitClass="btn btn-secondary btn-sm" resetOnSuccess>
                <div className="min-w-48 flex-1"><label className="label" htmlFor={`department-name-${org.id}`}>Department name</label><input className="input" id={`department-name-${org.id}`} name="name" required maxLength={120} /></div>
              </ActionForm>
              <div className="mt-4 space-y-4">
                {allDepartments.filter((department) => department.organisationId === org.id).map((department) => (
                  <div key={department.id} className="rounded-lg border border-slate-100 p-3">
                    {department.archivedAt ? (
                      <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">This department is archived and read-only. Restore it before changing its name or logos.</p>
                    ) : (
                      <>
                      <ActionForm action={renameDepartment.bind(null, department.id)} className="mb-3 flex flex-wrap items-end gap-2" submitLabel="Save name" submitClass="btn btn-secondary btn-sm">
                        <div className="min-w-48 flex-1"><label className="label" htmlFor={`department-name-edit-${department.id}`}>Department name</label><input className="input" id={`department-name-edit-${department.id}`} name="name" required maxLength={120} defaultValue={department.name} /></div>
                      </ActionForm>
                      <ActionForm action={saveDepartmentBranding.bind(null, department.id)} className="space-y-3" submitLabel="Save department logos" warnUnsaved>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div><label className="label" htmlFor={`dept-primary-mode-${department.id}`}>Primary logo</label><select className="input" id={`dept-primary-mode-${department.id}`} name="primaryLogoMode" defaultValue={department.primaryLogoMode}><option value="inherit">Use organisation logo</option><option value="custom">Use department logo</option><option value="hidden">Hide this logo</option></select></div>
                          <div><label className="label" htmlFor={`dept-secondary-mode-${department.id}`}>Secondary logo</label><select className="input" id={`dept-secondary-mode-${department.id}`} name="secondaryLogoMode" defaultValue={department.secondaryLogoMode}><option value="inherit">Use organisation logo</option><option value="custom">Use department logo</option><option value="hidden">Hide this logo</option></select></div>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <ImageUploader kind="branding" departmentId={department.id} organisationId={org.id} label="Department primary logo" urlName="primaryLogoUrl" pathName="primaryLogoPath" clearName="clearPrimary" initialUrl={department.primaryLogoUrl} initialPath={department.primaryLogoPath} previewFit="contain" />
                          <ImageUploader kind="branding" departmentId={department.id} organisationId={org.id} label="Department secondary logo" urlName="secondaryLogoUrl" pathName="secondaryLogoPath" clearName="clearSecondary" initialUrl={department.secondaryLogoUrl} initialPath={department.secondaryLogoPath} previewFit="contain" />
                        </div>
                      </ActionForm>
  
                      </>
                    )}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <div className="text-xs text-slate-600">{department.archivedAt ? 'Archived department — unavailable for new elections.' : 'Active department — available for new elections.'}</div>
                      <ActionForm action={setDepartmentArchived.bind(null, department.id)} submitLabel={department.archivedAt ? 'Restore department' : 'Archive department'} submitClass="btn btn-secondary btn-sm" confirm={department.archivedAt ? 'Restore this department for future elections? Existing election history will remain unchanged.' : 'Archive this department? It will no longer be selectable for new elections, but existing elections and their saved branding will remain unchanged.'}>
                        <input type="hidden" name="archived" value={String(!department.archivedAt)} />
                      </ActionForm>
                    </div>
                  </div>
                ))}
                {allDepartments.every((department) => department.organisationId !== org.id) && <p className="hint">No departments created yet.</p>}
              </div>
            </div>} access={<>
            <div>
              <div className="mb-2 flex items-center gap-2"><h4 className="text-sm font-semibold text-slate-800">System Admin access</h4><HelpTip label="System Admin organisation access">Assigning grants this System Admin access to this organisation only. Revoking removes that organisation access; it does not delete or suspend the administrator’s account.</HelpTip></div>
              {superAdmin && (eligibleOrganisationAdmins.length === 0 ? <p className="text-sm text-slate-600">Create a System Admin on the Admins page first.</p> : (
                <ul className="divide-y divide-slate-100">
                  {eligibleOrganisationAdmins.map((account) => {
                    const hasAccess = assigned.has(`${account.id}:${org.id}`);
                    return <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="text-sm text-slate-700">{account.name}</span>
                      <ActionForm action={setSystemAdminOrganisation} submitLabel={hasAccess ? 'Revoke access' : 'Assign access'} submitClass={hasAccess ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm'}>
                        <input type="hidden" name="adminId" value={account.id} /><input type="hidden" name="organisationId" value={org.id} /><input type="hidden" name="assigned" value={String(!hasAccess)} />
                      </ActionForm>
                    </li>;
                  })}
                </ul>
              ))}
            </div><div>
              <div className="mb-2 flex items-center gap-2"><h4 className="text-sm font-semibold text-slate-800">Create election accounts</h4><HelpTip label="Election Manager accounts">These accounts are scoped to this organisation. Their election-level permissions are assigned separately. Setup links are single-use and expire after 30 minutes.</HelpTip></div>
              <div className="grid gap-3 md:grid-cols-2">
                {(['election_manager', 'assistant_election_manager'] as const).map((role) => <ActionForm key={role} action={createElectionAccount.bind(null, org.id, role)} className="rounded-lg border border-slate-200 p-3" submitLabel={role === 'election_manager' ? 'Create Election Manager' : 'Create Assistant'} submitClass="btn btn-secondary btn-sm" shareLink={{ title: `${role === 'election_manager' ? 'Election Manager' : 'Assistant Election Manager'} setup`, message: `Complete your ${role === 'election_manager' ? 'Election Manager' : 'Assistant Election Manager'} account setup for ${org.name}. This one-time link expires in 30 minutes.`, emailField: 'email', organizationName: org.name, organizationEmail: org.contactEmail }}>
                  <p className="mb-2 text-sm font-semibold text-slate-800">{role === 'election_manager' ? 'Election Manager' : 'Assistant Election Manager'}</p>
                  <label className="label" htmlFor={`${role}-name-${org.id}`}>Name</label><input className="input mb-2" id={`${role}-name-${org.id}`} name="name" required maxLength={100} />
                  <label className="label" htmlFor={`${role}-email-${org.id}`}>Email</label><input className="input mb-3" id={`${role}-email-${org.id}`} name="email" type="email" required />
                </ActionForm>)}
              </div>
              <p className="hint mt-2">Each account receives a single-use setup link. Assign Election Managers to individual elections below.</p>
              <details className="mt-3 rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-700">Assign an existing administrator account</summary>
                <p className="mt-2 text-xs text-slate-600">Select an existing BallotBox identity and explicitly assign its role in this organisation. Its roles in other organisations remain unchanged.</p>
                {eligibleOrganisationAdmins.length === 0 ? <p className="hint mt-2">No eligible existing administrator accounts are available.</p> : <ActionForm action={setDelegatedAccountOrganisationAccess} className="mt-3 grid gap-2" submitLabel="Assign existing account" submitClass="btn btn-primary btn-sm">
                  <label className="label" htmlFor={`existing-admin-${org.id}`}>Administrator account</label>
                  <select className="input" id={`existing-admin-${org.id}`} name="adminId" required defaultValue="">
                    <option value="" disabled>Choose an account</option>
                    {eligibleOrganisationAdmins.map((account) => <option key={account.id} value={account.id}>{account.name} · {account.email} · {account.status}</option>)}
                  </select>
                  <label className="label" htmlFor={`existing-admin-role-${org.id}`}>Role in this organisation</label>
                  <select className="input" id={`existing-admin-role-${org.id}`} name="role" defaultValue="election_manager">
                    <option value="system_admin">System Admin</option><option value="election_manager">Election Manager</option><option value="assistant_election_manager">Assistant Election Manager</option>
                  </select>
                  <input type="hidden" name="organisationId" value={org.id}/><input type="hidden" name="assigned" value="true"/>
                </ActionForm>}
              </details>
              <details className="mt-3 rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-700 inline-flex items-center gap-1">Organisation access history <HelpTip label="Organisation access history">Shows recent assignments and revocations, who performed them and when. Use this history to investigate access changes; it is not a complete sign-in log.</HelpTip></summary>
                <p className="mt-2 text-xs text-slate-500">Recent System Admin and delegated-account assignment/revocation events.</p>
                {assignmentEvents.filter((event) => event.organisationId === org.id).length === 0
                  ? <p className="mt-2 text-xs text-slate-500">No assignment history recorded yet.</p>
                  : <ol className="mt-2 divide-y divide-slate-100">
                    {assignmentEvents.filter((event) => event.organisationId === org.id).map((event) => (
                      <li key={event.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
                        <div><p className="font-medium text-slate-700">{event.action.endsWith('.revoke') ? 'Access revoked' : 'Access assigned'} · {String((event.meta as Record<string, unknown> | null)?.role ?? (event.action.startsWith('organisation.admin.') ? 'System Admin' : 'Organisation account'))}</p><p className="text-slate-500">By {event.actor} · Account ID {event.targetId ?? 'unavailable'}</p></div>
                        <time className="text-slate-500" dateTime={event.createdAt.toISOString()}>{event.createdAt.toLocaleString()}</time>
                      </li>
                    ))}
                  </ol>}
              </details>
              <div className="mt-4 border-t border-slate-100 pt-3">
                <h5 className="mb-2 text-sm font-semibold text-slate-800">Existing organisation accounts</h5>
                {delegatedAccounts.filter((account) => account.organisationId === org.id && (account.role === 'election_manager' || account.role === 'assistant_election_manager')).length === 0
                  ? <p className="hint">No Election Manager accounts have been created for this organisation yet.</p>
                  : <ul className="divide-y divide-slate-100">
                    {delegatedAccounts.filter((account) => account.organisationId === org.id && (account.role === 'election_manager' || account.role === 'assistant_election_manager')).map((account) => (
                      <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <div><p className="text-sm font-medium text-slate-800">{account.name}</p><p className="text-xs text-slate-500">{account.role === 'election_manager' ? 'Election Manager' : 'Assistant Election Manager'} · {account.accountStatus}</p></div>
                        <div className="flex flex-wrap items-center gap-2">
                          <ActionForm action={setDelegatedAccountOrganisationAccess} submitLabel={assigned.has(`${account.id}:${org.id}`) ? 'Update role' : 'Assign access'} submitClass="btn btn-primary btn-sm">
                            <input type="hidden" name="adminId" value={account.id} /><input type="hidden" name="organisationId" value={org.id} /><input type="hidden" name="assigned" value="true" />
                            <select className="input min-h-9 text-xs" name="role" defaultValue={account.role} aria-label={`Role for ${account.name}`}><option value="system_admin">System Admin</option><option value="election_manager">Election Manager</option><option value="assistant_election_manager">Assistant Election Manager</option></select>
                          </ActionForm>
                          {assigned.has(`${account.id}:${org.id}`) && <ActionForm action={setDelegatedAccountOrganisationAccess} submitLabel="Revoke access" submitClass="btn btn-secondary btn-sm">
                            <input type="hidden" name="adminId" value={account.id} /><input type="hidden" name="organisationId" value={org.id} /><input type="hidden" name="assigned" value="false" />
                          </ActionForm>}
                          {account.accountStatus === 'invitation_pending' && assigned.has(`${account.id}:${org.id}`) && <>
                            <details className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                              <summary className="cursor-pointer text-xs font-semibold text-indigo-700 inline-flex items-center gap-1">Correct invitation email <HelpTip label="Correct a pending invitation">Use only before the invitee completes setup. Updating the email invalidates earlier unused setup links and sends or provides a replacement link.</HelpTip></summary>
                              <ActionForm action={updatePendingAdminEmail.bind(null, account.id)} className="mt-2 flex flex-wrap items-end gap-2"
                                submitLabel="Update email & send new link" submitClass="btn btn-primary btn-sm"
                                shareLink={{ title: 'Ballot Box administrator setup', message: 'Use this new one-time link to complete your Ballot Box administrator account setup. Any earlier unused setup link has been invalidated.', emailField: 'email' }}>
                                <div className="min-w-48 flex-1">
                                  <label className="label" htmlFor={`org-pending-email-${account.id}`}>Correct email address</label>
                                  <input className="input" id={`org-pending-email-${account.id}`} name="email" type="email" required maxLength={254} />
                                </div>
                              </ActionForm>
                            </details>
                            <ActionForm action={resendAdminInvite.bind(null, account.id)} submitLabel="Resend setup link" submitClass="btn btn-secondary btn-sm"
                              shareLink={{ title: 'Ballot Box administrator setup', message: 'Use this new one-time link to complete your Ballot Box administrator account setup. Any earlier unused setup link has been invalidated.', email: account.email }} />
                          </>}
                        </div>
                      </li>
                    ))}
                  </ul>}
              </div>
            </div>
            </>} lifecycle={<div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center gap-2"><h4 className="font-semibold text-slate-800">Organisation status</h4><HelpTip label="Organisation lifecycle">Suspending or deactivating blocks assigned administrators from accessing this organisation. Historical elections and records remain. Reactivation restores access subject to the administrator’s assignments.</HelpTip></div>
              <div className="mt-3 flex flex-wrap items-center gap-2"><StatusBadge value={org.status} /><span className="text-xs text-slate-500">Organisation ID: {org.id}</span></div>
              <p className="mt-3 text-sm text-slate-600">Suspending or deactivating an organisation blocks its assigned administrators from accessing its elections. Reactivate it to restore access. Existing elections and historical records are retained.</p>
              {superAdmin && <ActionForm action={setOrganisationStatus} className="mt-4 flex flex-wrap items-end gap-2" submitLabel="Update status" submitClass="btn btn-secondary btn-sm" confirm="Changing organisation status affects access for every assigned administrator. Continue?">
                <input type="hidden" name="organisationId" value={org.id} />
                <div className="min-w-48 flex-1">
                  <label className="label" htmlFor={`org-status-${org.id}`}>Organisation status</label>
                  <select className="input" id={`org-status-${org.id}`} name="status" defaultValue={org.status}>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                    <option value="deactivated">Deactivated / archived</option>
                  </select>
                </div>
              </ActionForm>}
            </div>} />
          </div>
        ) }))} />}
      </section>

      {superAdmin && <section className="card">
        <div className="flex items-center gap-2"><h2 className="font-bold text-slate-900">Legacy elections without an organisation ({unassignedElections.length})</h2><HelpTip label="Legacy election assignment">Assign each legacy election to the correct organisation before delegated access is granted. Bulk assignment is all-or-nothing: if a selected record is invalid or already assigned, the batch is rejected rather than partially applied.</HelpTip></div>
        <p className="hint mt-1">These records remain unassigned until a Super Admin places them in the correct organisation. Select multiple records to assign them together.</p>
        {unassignedElections.length > 0 && activeOrganisations.length === 0 ? <p className="mt-4 text-sm text-slate-600">Create an organisation before assigning elections.</p> : unassignedElections.length > 0 ? (
          <LegacyElectionBulkAssignment elections={unassignedElections} organisations={activeOrganisations.map((org) => ({ id: org.id, name: org.name }))} action={assignLegacyElectionsBulk} />
        ) : <p className="hint mt-3">There are no unassigned legacy elections.</p>}
      </section>}
    </div>
  );
}
