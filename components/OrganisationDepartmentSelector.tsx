'use client';

import { useMemo, useState } from 'react';

type OrganisationOption = { id: string; name: string };
type DepartmentOption = { id: string; organisationId: string; name: string };

export function OrganisationDepartmentSelector({ organisations, departments }: {
  organisations: OrganisationOption[];
  departments: DepartmentOption[];
}) {
  const [organisationId, setOrganisationId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const availableDepartments = useMemo(
    () => departments.filter((department) => department.organisationId === organisationId),
    [departments, organisationId],
  );

  return (
    <div className="space-y-4">
      <div>
        <label className="label" htmlFor="organisationId">Organisation</label>
        <select className="input" id="organisationId" name="organisationId" required value={organisationId} onChange={(event) => { setOrganisationId(event.target.value); setDepartmentId(''); }}>
          <option value="" disabled>Select organisation</option>
          {organisations.map((organisation) => <option key={organisation.id} value={organisation.id}>{organisation.name}</option>)}
        </select>
        {organisations.length === 0 && <p className="hint mt-1">No organisation assigned to your account allows election creation.</p>}
      </div>
      <div>
        <label className="label" htmlFor="departmentId">Department (optional)</label>
        <select className="input" id="departmentId" name="departmentId" value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} disabled={!organisationId || availableDepartments.length === 0}>
          <option value="">Use organisation-wide branding</option>
          {availableDepartments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
        </select>
        <p className="hint">Choose a department only if this election should use its logo overrides. Otherwise, it inherits the organisation branding.</p>
      </div>
    </div>
  );
}
