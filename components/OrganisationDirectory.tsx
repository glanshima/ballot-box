'use client';

import { useMemo, useRef, useState, type ReactNode } from 'react';

type OrganisationItem = {
  id: string;
  name: string;
  slug: string;
  status: string;
  content: ReactNode;
};

export function OrganisationDirectory({ items }: { items: OrganisationItem[] }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const detailRefs = useRef(new Map<string, HTMLDetailsElement>());
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return items.filter((item) => {
      const matchesQuery = !needle || item.name.toLocaleLowerCase().includes(needle) || item.slug.toLocaleLowerCase().includes(needle);
      const matchesStatus = status === 'all' || item.status === status;
      return matchesQuery && matchesStatus;
    });
  }, [items, query, status]);

  function toggleAll(next: boolean) {
    detailRefs.current.forEach((element) => { element.open = next; });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="min-w-52 flex-1">
          <label className="label" htmlFor="organisation-search">Search organisations</label>
          <input id="organisation-search" className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or URL slug" />
        </div>
        <div className="w-full sm:w-48">
          <label className="label" htmlFor="organisation-status-filter">Status</label>
          <select id="organisation-status-filter" className="input" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="deactivated">Deactivated / archived</option>
          </select>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleAll(true)}>Expand all</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleAll(false)}>Collapse all</button>
        </div>
      </div>
      <p className="text-xs text-slate-500" aria-live="polite">Showing {filtered.length} of {items.length} organisations.</p>
      {filtered.length === 0 ? <p className="card text-sm text-slate-600">No organisations match your search and status filter.</p> : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <details key={item.id} ref={(element) => { if (element) detailRefs.current.set(item.id, element); else detailRefs.current.delete(item.id); }} className="card group">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="block font-semibold text-slate-900">{item.name}</span>
                  <span className="block text-xs text-slate-500">/{item.slug}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium capitalize text-slate-700">{item.status.replaceAll('_', ' ')}</span>
                  <span className="text-xs font-semibold text-indigo-700 group-open:hidden">Expand</span>
                  <span className="hidden text-xs font-semibold text-indigo-700 group-open:inline">Collapse</span>
                </span>
              </summary>
              <div className="mt-4 border-t border-slate-100 pt-4">{item.content}</div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
