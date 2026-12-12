'use client';

import { useMemo, useState } from 'react';
import { ActionForm } from '@/components/ActionForm';
import type { ActionState } from '@/lib/action-utils';

type ElectionItem = { id: string; title: string };
type OrganisationItem = { id: string; name: string };

export function LegacyElectionBulkAssignment({
  elections,
  organisations,
  action,
}: {
  elections: ElectionItem[];
  organisations: OrganisationItem[];
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return elections.filter((item) => item.title.toLocaleLowerCase().includes(needle));
  }, [elections, query]);
  const visibleIds = visible.map((item) => item.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id));

  function toggle(id: string, checked: boolean) {
    setSelected((current) => checked ? [...new Set([...current, id])] : current.filter((value) => value !== id));
  }

  function toggleVisible() {
    setSelected((current) => allVisibleSelected
      ? current.filter((id) => !visibleIds.includes(id))
      : [...new Set([...current, ...visibleIds])]);
  }

  return (
    <ActionForm action={action} className="mt-3 space-y-3" submitLabel={`Assign ${selected.length || 'selected'} election(s)`} submitClass="btn btn-primary">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-52 flex-1">
          <label className="label" htmlFor="legacy-election-search">Search unassigned elections</label>
          <input id="legacy-election-search" className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by election title" />
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={toggleVisible} disabled={visible.length === 0}>
          {allVisibleSelected ? 'Clear visible selection' : 'Select visible'}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>{visible.length} matching elections</span>
        <span>{selected.length} selected</span>
      </div>
      <div className="max-h-80 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
        {visible.length === 0 ? <p className="py-4 text-center text-sm text-slate-500">No elections match this search.</p> : visible.map((election) => (
          <label key={election.id} className="flex items-start gap-2 text-sm text-slate-800">
            <input className="mt-1" type="checkbox" name="electionIds" value={election.id} checked={selected.includes(election.id)} onChange={(event) => toggle(election.id, event.target.checked)} />
            <span>{election.title}</span>
          </label>
        ))}
      </div>
      <div className="max-w-md">
        <label className="label" htmlFor="legacy-bulk-organisation">Destination organisation</label>
        <select className="input" id="legacy-bulk-organisation" name="organisationId" required defaultValue="">
          <option value="" disabled>Select organisation</option>
          {organisations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
        </select>
      </div>
      <p className="hint">The assignment is all-or-nothing. If any selected election has already been assigned, none of the selected records will be changed.</p>
      {selected.map((id) => <input key={id} type="hidden" name="electionIds" value={id} />)}
    </ActionForm>
  );
}
