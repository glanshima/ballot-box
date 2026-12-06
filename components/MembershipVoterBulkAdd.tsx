'use client';

import { useState } from 'react';
import { addMembersAsVoters } from '@/lib/actions/membership';

type Member = { id: string; membershipNumber: string | null; fullName: string; email: string | null; phone: string | null; status: string };

export function MembershipVoterBulkAdd({ electionId, members, existingVoterIds }: {
  electionId: string; members: Member[]; existingVoterIds: string[];
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const existing = new Set(existingVoterIds);
  const selectable = members.filter((m) => m.status === 'active' && !!(m.email || m.phone) && !existing.has(m.id));
  const allSelected = selectable.length > 0 && selectable.every((m) => selected.includes(m.id));

  async function submit() {
    if (!selected.length || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const response = await addMembersAsVoters(electionId, selected);
      setResult({ ok: !!response?.ok, text: response?.ok ? response.message ?? 'Selected members were added as voters.' : response?.error ?? 'Could not add members as voters.' });
      if (response?.ok) setSelected([]);
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : 'Could not add members as voters.' });
    } finally {
      setBusy(false);
    }
  }

  return <details className="card">
    <summary className="cursor-pointer font-semibold">Add register members as voters</summary>
    <p className="mt-2 text-sm text-slate-600">Select active members to add to this election’s voter list. Members with a matching email or phone already on the voter list are excluded.</p>
    {members.length === 0 ? <p className="mt-3 text-sm text-slate-600">No members are shown by the current search.</p> : <div className="mt-3 space-y-2">
      <label className="flex items-center gap-2 border-b pb-2 text-sm font-semibold">
        <input type="checkbox" checked={allSelected} disabled={selectable.length === 0 || busy}
          onChange={(e) => setSelected(e.target.checked ? selectable.map((m) => m.id) : [])} />
        Select all available members shown ({selectable.length})
      </label>
      <div className="max-h-56 space-y-1 overflow-y-auto">
        {members.map((member) => {
          const already = existing.has(member.id);
          const disabled = already || member.status !== 'active' || (!member.email && !member.phone) || busy;
          const checked = selected.includes(member.id);
          return <label key={member.id} className={`flex items-center gap-2 rounded px-2 py-1.5 text-sm ${disabled ? 'text-slate-500' : 'hover:bg-slate-50'}`}>
            <input type="checkbox" checked={checked} disabled={disabled}
              onChange={(e) => setSelected((current) => e.target.checked ? [...current, member.id] : current.filter((id) => id !== member.id))} />
            <span className="font-mono">{member.membershipNumber ?? 'Number unavailable'}</span><span>{member.fullName}</span>
            {already ? <span className="ml-auto text-xs">Already on voter list</span>
              : member.status !== 'active' ? <span className="ml-auto text-xs">Inactive</span>
                : !member.email && !member.phone ? <span className="ml-auto text-xs">Needs email or phone</span> : null}
          </label>;
        })}
      </div>
      <button type="button" className="btn btn-primary" disabled={busy || selected.length === 0} onClick={() => void submit()}>
        {busy ? 'Adding voters…' : `Add ${selected.length} selected as voters`}
      </button>
    </div>}
    {result && <p role={result.ok ? 'status' : 'alert'} className={`mt-3 rounded-md px-3 py-2 text-sm ${result.ok ? 'bg-green-50 text-green-900' : 'bg-red-50 text-red-800'}`}>{result.text}</p>}
  </details>;
}
