'use client';

import { useState } from 'react';
import { switchActiveOrganisation } from '@/lib/actions/organisation-context';

type OrganisationOption = { id: string; name: string; role: string };

export function OrganisationSwitcher({ organisations, activeOrganisationId }: {
  organisations: OrganisationOption[];
  activeOrganisationId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [destinationId, setDestinationId] = useState('');
  const active = organisations.find((item) => item.id === activeOrganisationId) ?? null;
  if (organisations.length < 2) return null;
  const destination = organisations.find((item) => item.id === destinationId) ?? null;
  return <div className="relative min-w-0">
    <button type="button" className="flex min-h-10 max-w-56 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left text-xs text-slate-700 hover:bg-slate-50" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      <span className="min-w-0"><span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Organisation</span><span className="block truncate font-semibold">{active?.name ?? 'Select organisation'}</span></span>
      <span aria-hidden="true">▾</span>
    </button>
    {open && <div className="absolute left-0 top-12 z-50 w-[min(92vw,25rem)] rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
      <h2 className="text-sm font-semibold text-slate-900">Switch organisation</h2>
      <p className="mt-1 text-xs text-slate-600">Every switch, including switching back, requires confirmation using the exact ID of the destination organisation.</p>
      <label className="mt-3 block text-xs font-semibold text-slate-700" htmlFor="switch-destination">Destination organisation</label>
      <select id="switch-destination" value={destinationId} onChange={(event) => setDestinationId(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm">
        <option value="">Choose an organisation</option>
        {organisations.map((item) => <option key={item.id} value={item.id}>{item.name} — {item.role.replaceAll('_', ' ')}</option>)}
      </select>
      {destination && <>
        <div className="mt-3 rounded-lg bg-slate-50 p-3">
          <p className="text-xs font-semibold text-slate-800">{destination.name}</p>
          <p className="mt-1 break-all font-mono text-xs text-slate-600">{destination.id}</p>
          <button type="button" className="mt-2 text-xs font-semibold text-indigo-700 underline" onClick={() => void navigator.clipboard?.writeText(destination.id)}>Copy organisation ID</button>
        </div>
        <form action={switchActiveOrganisation} className="mt-3">
          <input type="hidden" name="organisationId" value={destination.id}/>
          <label htmlFor="switch-confirmation" className="block text-xs font-semibold text-slate-700">Enter the destination ID to confirm</label>
          <input id="switch-confirmation" name="confirmation" required autoComplete="off" spellCheck={false} placeholder="Paste or type the exact organisation ID" className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-xs"/>
          <button type="submit" className="mt-3 min-h-10 w-full rounded-lg bg-indigo-700 px-3 text-sm font-semibold text-white hover:bg-indigo-800">Confirm organisation switch</button>
        </form>
      </>}
      <button type="button" className="mt-3 min-h-9 text-xs font-semibold text-slate-600 underline" onClick={() => { setOpen(false); setDestinationId(''); }}>Cancel</button>
    </div>}
  </div>;
}
