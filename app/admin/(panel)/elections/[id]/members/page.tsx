import { asc, eq } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { MembershipImport } from '@/components/MembershipImport';
import { addMembershipRecord, assignMembershipRoles, linkVoterToMembership, membershipAdminOptions, membershipRowsForAdmin, saveMembershipSettings, updateMembershipRecord } from '@/lib/actions/membership';
import { isSuper, requireElectionPage, electionMembershipRoleList } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { eligibilityRules, ELECTION_MEMBERSHIP_ROLES, voters } from '@/lib/db/schema';
import { maskPhone } from '@/lib/membership/identity';
import { CountryPhoneInput } from '@/components/CountryPhoneInput';
import { MembershipVoterBulkAdd } from '@/components/MembershipVoterBulkAdd';
import { getEnv } from '@/lib/env';
import { HelpTip } from '@/components/HelpTip';

const roleLabels: Record<(typeof ELECTION_MEMBERSHIP_ROLES)[number], string> = {
  register_viewer: 'View register',
  register_manager: 'Add, edit and import members',
  register_exporter: 'Export register',
  eligibility_manager: 'Configure verification and eligibility',
  correction_officer: 'Correct records after launch',
};

export default async function MembersTab({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; section?: string }>;
}) {
  const { id } = await params;
  const { q = '', section: rawSection = 'register' } = await searchParams;
  const section = ['register', 'import', 'rules', 'roles'].includes(rawSection) ? rawSection : 'register';
  const { user, election } = await requireElectionPage(id);
  const superAdmin = isSuper(user);
  const roles = await electionMembershipRoleList(user, id);
  const canView = superAdmin || roles.some((r) => ['register_viewer', 'register_manager', 'register_exporter', 'correction_officer'].includes(r));
  const canManage = superAdmin || roles.includes('register_manager') && election.status === 'draft';
  const canCorrect = superAdmin || roles.includes('correction_officer');
  const canConfigure = superAdmin || roles.includes('eligibility_manager');
  const members = canView ? await membershipRowsForAdmin(id, q) : [];
  const unreadableMembershipNumbers = members.filter((member) => member.membershipNumber === null).length;
  const criteria = canConfigure ? await getDb().select().from(eligibilityRules).where(eq(eligibilityRules.electionId, id)).orderBy(asc(eligibilityRules.sortOrder)) : [];
  const assignedAdmins = superAdmin ? await membershipAdminOptions(id) : [];
  const adminIds = [...new Set(assignedAdmins.map((a) => a.id))];
  const voterRows = canView ? await getDb().select({ id: voters.id, name: voters.name, email: voters.email, phone: voters.phone, membershipRecordId: voters.membershipRecordId }).from(voters).where(eq(voters.electionId, id)) : [];
  const alreadyVoterMemberIds = members.filter((m) => voterRows.some((v) => v.membershipRecordId === m.id
    || (!!m.email && v.email?.toLowerCase() === m.email.toLowerCase())
    || (!!m.phone && v.phone === m.phone))).map((m) => m.id);
  const roleMap = new Map<string, string[]>();
  for (const row of assignedAdmins) {
    if (!row.roles) continue;
    roleMap.set(row.id, [...(roleMap.get(row.id) ?? []), row.roles]);
  }

  const memberTabs = [
    ...(canView ? [{ id: 'register', label: 'Register' }] : []),
    ...(canManage && election.status === 'draft' ? [{ id: 'import', label: 'Import and add' }] : []),
    ...(canConfigure ? [{ id: 'rules', label: 'Rules' }] : []),
    ...(superAdmin ? [{ id: 'roles', label: 'Roles' }] : []),
  ];
  return <div className="space-y-6">
    <nav aria-label="Member register sections" className="tab-scroll border-b border-slate-200">
      {memberTabs.map((tab) => <a key={tab.id} href={`?section=${tab.id}`} aria-current={section === tab.id ? 'page' : undefined} className="tab">{tab.label}</a>)}
    </nav>
    {section === 'register' && <>
    <section className="card">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold">Membership register</h2><HelpTip label="Membership register">Membership numbers are encrypted at rest and unique within this election. The register is editable before launch and frozen afterward; phone numbers are masked in the list.</HelpTip></div>
      <p className="hint mt-1">Search the election register by member name or membership number, then review the member’s status and masked phone number.</p>
      <p className="mt-2 text-sm">Status: <strong>{election.status === 'draft' ? 'Editable before launch' : 'Frozen after launch'}</strong></p>
    </section>

    </>}

    {section === 'import' && election.status !== 'draft' && <section className="card" role="status">
      <h2 className="font-bold">Import and add are unavailable</h2>
      <p className="mt-2 text-sm text-slate-700">The membership register is frozen after an election leaves Draft. Imports and adding members are available while the election is in Draft.</p>
    </section>}
    {section === 'import' && election.status === 'draft' && !canManage && <section className="card" role="status">
      <h2 className="font-bold">Import access is restricted</h2>
      <p className="mt-2 text-sm text-slate-700">Ask the super admin to assign you the membership register manager role for this election.</p>
    </section>}

    {section === 'rules' && canConfigure && <section className="card space-y-4">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold">Verification and eligibility settings</h2><HelpTip label="Verification and eligibility">Choose independent verification methods for voters, nominators, and contestants. Membership-number checks also confirm the registered phone, either with an OTP or by matching the full number; eligibility requirements are shown for acknowledgment and reviewed by admins.</HelpTip></div>
      <p className="hint">These verification and eligibility rules apply only to this election and can be changed while it is a draft.</p>
      <ActionForm action={saveMembershipSettings.bind(null, id)} submitLabel="Save settings">
        <div className="grid gap-4 md:grid-cols-3">
          {([
            ['voterVerificationMethod', 'Voter verification', election.voterVerificationMethod],
            ['nominatorVerificationMethod', 'Nominator verification', election.nominatorVerificationMethod],
            ['contestantVerificationMethod', 'Contestant verification', election.contestantVerificationMethod],
          ] as const).map(([name, label, value]) => <div key={name}>
            <label className="label" htmlFor={name}>{label}</label>
            <select className="input" id={name} name={name} defaultValue={value} disabled={election.status !== 'draft'}>
              <option value="legacy">Keep current flow</option><option value="email">Email verification</option><option value="phone">Phone verification</option><option value="membership_number">Membership number + registered phone</option>
            </select>
          </div>)}
        </div>
        <p className="hint">When contestant eligibility is “Registered members only”, contestant verification must be set to membership number. The verified membership record is linked to the candidate’s application; the ID is not copied into a second field.</p>
        <div className="grid gap-4 md:grid-cols-3">
          <div><label className="label" htmlFor="membershipPhoneCheck">Membership phone check</label><select className="input" id="membershipPhoneCheck" name="membershipPhoneCheck" defaultValue={election.membershipPhoneCheck} disabled={election.status !== 'draft'}><option value="otp">Send OTP to registered phone</option><option value="match">Confirm full phone number, no OTP</option></select></div>
          <div><label className="label" htmlFor="membershipNumberFormat">Membership number format</label><select className="input" id="membershipNumberFormat" name="membershipNumberFormat" defaultValue={election.membershipNumberFormat} disabled={election.status !== 'draft'}><option value="numeric">Numbers only</option><option value="alphanumeric">Letters and numbers</option></select></div>
          <div><label className="label" htmlFor="membershipNumberMaxLength">Maximum membership number length</label><input className="input" id="membershipNumberMaxLength" name="membershipNumberMaxLength" type="number" min={1} max={64} defaultValue={election.membershipNumberMaxLength} disabled={election.status !== 'draft'} /></div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div><label className="label" htmlFor="contestantEligibility">Contestant eligibility</label><select className="input" id="contestantEligibility" name="contestantEligibility" defaultValue={election.contestantEligibility} disabled={election.status !== 'draft'}><option value="legacy">Keep current behavior</option><option value="members_only">Registered members only</option><option value="members_or_external">Members and external candidates</option></select></div>
          <div><label className="label" htmlFor="maxCandidatesPerNominator">Maximum candidates per nominator</label><input className="input" id="maxCandidatesPerNominator" name="maxCandidatesPerNominator" type="number" min={1} max={100} defaultValue={election.maxCandidatesPerNominator ?? ''} placeholder="No limit" disabled={election.status !== 'draft'} /></div>
        </div>
        <div><label className="label" htmlFor="eligibilityCriteria">Additional eligibility requirements (one per line)</label><textarea className="input" id="eligibilityCriteria" name="eligibilityCriteria" rows={5} maxLength={6000} defaultValue={criteria.map((r) => r.label).join('\n')} disabled={election.status !== 'draft'} placeholder={'Example: Must have been a member for at least one year'} /><p className="hint">Candidates acknowledge these requirements; admins review them before approval.</p></div>
      </ActionForm>
    </section>}

    {canView ? <>
      {section === 'import' && canManage && election.status === 'draft' && <div className="grid gap-6 lg:grid-cols-2">
        <section className="card"><div className="mb-3 flex items-center gap-2"><h2 className="font-bold">Import membership records</h2><HelpTip label="Membership CSV import">The election’s configured membership-number format and maximum length are checked during preview and import. The downloadable template shows the expected columns.</HelpTip></div><MembershipImport electionId={id} defaultCountryCode={getEnv().DEFAULT_COUNTRY_CALLING_CODE ?? '234'} /></section>
        <section className="card"><div className="mb-3 flex items-center gap-2"><h2 className="font-bold">Add one member</h2><HelpTip label="Add one member">The membership number must match this election’s configured format and length. A saved register record can later be linked to a voter.</HelpTip></div>
          <ActionForm action={addMembershipRecord.bind(null, id)} className="form-stack" submitLabel="Add member" submitClass="btn btn-primary w-full sm:w-auto" resetOnSuccess>
            <div><label className="label" htmlFor="membershipNumber">Membership number</label><input className="input" id="membershipNumber" name="membershipNumber" required maxLength={election.membershipNumberMaxLength} /></div>
            <div><label className="label" htmlFor="fullName">Full name</label><input className="input" id="fullName" name="fullName" required maxLength={200} /></div>
            <div><label className="label" htmlFor="memberEmail">Email</label><input className="input" id="memberEmail" name="email" type="email" maxLength={254} /></div>
            <CountryPhoneInput id="memberPhone" label="Phone" />
          </ActionForm>
        </section>
      </div>}

      {section === 'import' && canManage && election.status === 'draft' && members.length > 0 && voterRows.some((v) => !v.membershipRecordId) && <section className="card">
        <h2 className="mb-3 font-bold">Link a voter to a member</h2>
        <p className="hint mb-3">A voter must be linked to a register record to verify with a membership number.</p>
        <ActionForm action={linkVoterToMembership.bind(null, id)} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]" submitLabel="Link voter">
          <select className="input" name="membershipRecordId" required defaultValue=""><option value="" disabled>Select member</option>{members.filter((m) => !voterRows.some((v) => v.membershipRecordId === m.id)).map((m) => <option key={m.id} value={m.id}>{m.membershipNumber} · {m.fullName}</option>)}</select>
          <select className="input" name="voterId" required defaultValue=""><option value="" disabled>Select unlinked voter</option>{voterRows.filter((v) => !v.membershipRecordId).map((v) => <option key={v.id} value={v.id}>{v.name || v.email || v.phone || v.id}</option>)}</select>
        </ActionForm>
      </section>}

      {section === 'import' && canManage && election.status === 'draft' && members.length > 0 && <MembershipVoterBulkAdd electionId={id} members={members} existingVoterIds={alreadyVoterMemberIds} />}

      {section === 'register' && <>{!canManage && !canCorrect && election.status === 'draft' && <p className="hint">You have view-only access to the register.</p>}
      {roles.includes('register_exporter') || superAdmin ? <a className="btn btn-secondary" href={`/api/admin/elections/${id}/membership-export`}>Export register as CSV</a> : null}

      <section className="card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Members ({members.length}{members.length === 1000 ? '+' : ''})</h2><p className="hint">Phone numbers are masked in this view.</p></div>
          <form method="get" className="flex gap-2"><input className="input min-w-48" name="q" defaultValue={q} placeholder="Search name or number"/><button className="btn btn-secondary" type="submit">Search</button></form>
        </div>
        {unreadableMembershipNumbers > 0 && <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="alert">{unreadableMembershipNumbers} membership number(s) could not be decrypted with the configured key(s). The member records remain available, but these numbers cannot be displayed, searched, or exported until the original encryption key is restored as <code>APP_ENCRYPTION_KEY_PREVIOUS</code>. Unreadable numbers appear as “Unavailable” below.</p>}
        {members.length === 0 ? <p className="text-sm text-slate-600">No matching members.</p> : <table className="stack-table text-left">
          <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="py-2 pr-3">Membership no.</th><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Email</th><th className="py-2 pr-3">Phone</th><th className="py-2 pr-3">Status</th><th /></tr></thead>
          <tbody className="divide-y">{members.map((m) => <tr key={m.id}>
            <td data-label="Membership no." className="font-mono">{m.membershipNumber ?? 'Unavailable'}</td><td data-label="Name">{m.fullName}</td><td data-label="Email" className="break-all">{m.email ?? '—'}</td><td data-label="Phone">{m.phone ? maskPhone(m.phone) : '—'}</td><td data-label="Status">{m.status}</td>
            <td data-label="Actions" className="text-right">{(canManage && election.status === 'draft') || (canCorrect && election.status !== 'draft') ? <details className="text-left"><summary className="cursor-pointer text-indigo-700">Edit</summary><ActionForm action={updateMembershipRecord.bind(null, id, m.id)} className="mt-2 min-w-64 space-y-2" submitLabel={election.status === 'draft' ? 'Save' : 'Record correction'}>
              <input className="input" name="membershipNumber" aria-label="Membership number" defaultValue={m.membershipNumber ?? ''} required maxLength={election.membershipNumberMaxLength}/>
              <input className="input" name="fullName" aria-label="Full name" defaultValue={m.fullName} required maxLength={200}/>
              <input className="input" name="email" type="email" aria-label="Email" defaultValue={m.email ?? ''}/>
              <CountryPhoneInput label="Phone" defaultValue={m.phone ?? ''} />
              <select className="input" name="status" defaultValue={m.status}><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select>
              {election.status !== 'draft' && <input className="input" name="reason" aria-label="Correction reason" minLength={5} required placeholder="Reason for correction"/>}
            </ActionForm></details> : null}</td>
          </tr>)}</tbody>
        </table>}
      </section></>}
    </> : section === 'register' ? <section className="card"><h2 className="font-bold">Register access is restricted</h2><p className="mt-2 text-sm">Ask the super admin to assign you a membership-register role for this election.</p></section> : null}

    {section === 'roles' && superAdmin && <section className="card space-y-4">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold">Assistant manager roles</h2><HelpTip label="Membership roles">These roles grant access only to this election’s membership tools. Assign each role to an assistant manager already assigned to this election.</HelpTip></div><p className="hint">Assign any combination of election-scoped membership roles to an assistant manager already assigned to this election.</p>
      {adminIds.length === 0 ? <p className="text-sm">No assistant managers are assigned.</p> : assignedAdmins.filter((a, i) => adminIds.indexOf(a.id) === i).map((a) => <ActionForm key={a.id} action={assignMembershipRoles.bind(null, id)} className="border-t pt-3" submitLabel="Save roles">
        <input type="hidden" name="adminId" value={a.id}/><p className="mb-2 text-sm font-semibold">{a.name} · {a.email}</p>
        <div className="grid gap-2 sm:grid-cols-2">{ELECTION_MEMBERSHIP_ROLES.map((role) => <label key={role} className="flex min-h-11 items-center gap-2 text-sm"><input className="h-5 w-5 accent-indigo-700" type="checkbox" name="roles" value={role} defaultChecked={roleMap.get(a.id)?.includes(role)}/><span>{roleLabels[role]}</span></label>)}</div>
      </ActionForm>)}
    </section>}
  </div>;
}
