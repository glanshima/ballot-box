'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ElectionCountdown } from '@/components/ElectionCountdown';
import { StatusBadge } from '@/components/StatusBadge';
import { MONITORING_REFRESH_MS } from '@/lib/monitoring-config';
import type { MonitoringSnapshot } from '@/lib/monitoring';
import { formatInTimeZone } from '@/lib/timezone';

const statusOptions = [
  ['all', 'All'], ['live', 'Live'], ['scheduled', 'Scheduled'], ['draft', 'Draft'], ['closed', 'Closed'], ['published', 'Published'],
] as const;

export function MonitoringDashboard({ initialData, refreshUrl, filters }: { initialData: MonitoringSnapshot; refreshUrl: string; filters: Record<string, string> }) {
  const [data, setData] = useState(initialData);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);

  useEffect(() => {
    setData(initialData);
    setStale(false);
    setError('');
  }, [initialData]);

  const refresh = useCallback(async () => {
    if (busy.current || document.visibilityState === 'hidden') return;
    busy.current = true;
    setRefreshing(true);
    try {
      const response = await fetch(refreshUrl, { cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(response.status === 401 ? 'Your session has expired. Sign in again to resume monitoring.' : 'Could not refresh election data. Showing the last successful snapshot.');
      const snapshot = await response.json() as MonitoringSnapshot;
      setData(snapshot);
      setStale(false);
      setError('');
    } catch (cause) {
      setStale(true);
      setError(cause instanceof Error ? cause.message : 'Could not refresh election data.');
    } finally {
      busy.current = false;
      setRefreshing(false);
    }
  }, [refreshUrl]);

  useEffect(() => {
    const timer = window.setInterval(() => { void refresh(); }, MONITORING_REFRESH_MS.statusAndParticipation);
    const onVisibility = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, [refresh]);

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['Elections in your scope', data.summary.total], ['Live now', data.summary.live],
          ['Scheduled', data.summary.scheduled], ['Requiring attention', data.summary.attention],
          ['Draft', data.summary.draft], ['Closed', data.summary.closed],
          ['Published', data.summary.published], ['No ballots recorded', data.summary.noVotes],
          ['Eligible entries across elections', data.summary.eligibleEntries],
        ].map(([label, value]) => <div key={String(label)} className="card !p-4"><p className="text-sm text-slate-600">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-950">{value}</p></div>)}
      </div>
      <p className="text-xs text-slate-500">Summary cards cover every election you are authorized to manage; the filters below affect only the list. Eligible entries may include the same person in more than one election.</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{refreshing ? 'Refreshing…' : stale ? 'Showing stale data' : 'Last successful refresh'}: {formatInTimeZone(data.refreshedAt, 'Africa/Lagos')} WAT{stale && <span className="ml-2 font-semibold text-amber-800">Update failed</span>}</p>
        <button type="button" className="btn btn-secondary" onClick={() => void refresh()} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh now'}</button>
      </div>
      {error && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">{error}</p>}
      <form method="get" className="card grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div><label className="label" htmlFor="monitor-q">Search title or ID</label><input id="monitor-q" className="input" name="q" defaultValue={filters.q} maxLength={100} /></div>
        <div><label className="label" htmlFor="monitor-status">Lifecycle</label><select id="monitor-status" className="input" name="status" defaultValue={filters.status || 'all'}>{statusOptions.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div><label className="label" htmlFor="monitor-type">Election type</label><select id="monitor-type" className="input" name="type" defaultValue={filters.type || ''}><option value="">All types</option><option value="candidate">Candidate</option><option value="poll">Poll</option></select></div>
        <div><label className="label" htmlFor="monitor-manager">Election Manager</label><select id="monitor-manager" className="input" name="manager" defaultValue={filters.manager || ''}><option value="">All managers</option>{data.managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}</select></div>
        <div><label className="label" htmlFor="monitor-open-from">Opening from</label><input id="monitor-open-from" className="input" type="date" name="opensFrom" defaultValue={filters.opensFrom} /></div>
        <div><label className="label" htmlFor="monitor-close-to">Closing through</label><input id="monitor-close-to" className="input" type="date" name="closesTo" defaultValue={filters.closesTo} /></div>
        <div className="grid grid-cols-2 gap-2"><div><label className="label" htmlFor="turnout-min">Turnout min %</label><input id="turnout-min" className="input" type="number" name="turnoutMin" min="0" max="100" step="0.1" defaultValue={filters.turnoutMin} /></div><div><label className="label" htmlFor="turnout-max">Turnout max %</label><input id="turnout-max" className="input" type="number" name="turnoutMax" min="0" max="100" step="0.1" defaultValue={filters.turnoutMax} /></div></div>
        <div className="flex items-end gap-3"><label className="flex min-h-11 items-center gap-2 text-sm"><input className="h-5 w-5 accent-indigo-700" type="checkbox" name="attention" value="true" defaultChecked={filters.attention === 'true'} />Needs attention</label><button className="btn btn-primary" type="submit">Apply filters</button><Link className="btn btn-secondary" href="/admin">Reset</Link></div>
      </form>
      {data.elections.length === 0 ? <div className="card text-center text-sm text-slate-700">No elections match these filters.</div> : <ul className="space-y-3">
        {data.elections.map((election) => (
          <li key={election.id}>
            <Link href={`/admin/elections/${election.id}`} className="card group block space-y-3 transition duration-150 hover:border-indigo-400 hover:shadow-md">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-bold text-slate-950 group-hover:text-indigo-800">{election.title}</h2><p className="break-all text-xs text-slate-500">ID: {election.id}</p></div><div className="flex flex-wrap gap-2"><StatusBadge value={election.status} /><StatusBadge value={election.type} /></div></div>
              <div className="grid gap-2 text-sm text-slate-700 sm:grid-cols-2"><p>Scheduled: {formatInTimeZone(election.opensAt, election.timezone)} – {formatInTimeZone(election.closesAt, election.timezone)} <span className="text-xs">({election.timezone})</span></p><p>Manager(s): {election.managers || 'Not assigned'}</p></div>
              {election.status === 'live' || election.status === 'scheduled' ? <ElectionCountdown opensAt={election.opensAt} closesAt={election.closesAt} status="open" serverNow={data.serverNow} timezone={election.timezone} /> : election.status === 'draft' ? <p className="text-sm font-medium text-slate-600">Draft · launch this election before its scheduled window can begin.</p> : null}
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700"><span>{election.eligible} eligible</span><span>{election.participated} participated</span><span>{election.turnout}% turnout</span><span>{election.ballotCount} ballot record(s)</span><span>Results: {election.resultState}</span></div>
              {election.attention && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">Attention: {election.attention}</p>}
            </Link>
          </li>
        ))}
      </ul>}
      <nav className="flex items-center justify-between gap-3" aria-label="Election pages"><span className="text-sm text-slate-600">Page {data.page} of {data.totalPages} · {data.total} election(s)</span><div className="flex gap-2">{data.page > 1 && <Link className="btn btn-secondary" href={pageUrl(refreshUrl, data.page - 1)}>Previous</Link>}{data.page < data.totalPages && <Link className="btn btn-secondary" href={pageUrl(refreshUrl, data.page + 1)}>Next</Link>}</div></nav>
    </div>
  );
}

function pageUrl(refreshUrl: string, page: number) {
  const url = new URL(refreshUrl, 'https://internal.invalid');
  url.pathname = '/admin';
  url.searchParams.set('page', String(page));
  return `${url.pathname}${url.search}`;
}
