'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CopyButton } from '@/components/CopyButton';
import { ElectionCountdown } from '@/components/ElectionCountdown';
import { StatusBadge } from '@/components/StatusBadge';
import { LiveIndicator } from '@/components/LiveIndicator';
import { HelpTip } from '@/components/HelpTip';
import { MONITORING_REFRESH_MS } from '@/lib/monitoring-config';
import type { MonitoringElection, MonitoringSnapshot } from '@/lib/monitoring';
import { formatInTimeZone } from '@/lib/timezone';

const statusOptions = [
  ['all', 'All'], ['live', 'Live'], ['scheduled', 'Scheduled'], ['draft', 'Draft'], ['closed', 'Closed'], ['published', 'Published'],
] as const;

const formatCount = (value: number) => new Intl.NumberFormat('en-NG').format(value);

function isDefaultFilterValue(key: string, value: string) {
  if (key === 'status') return value === '' || value === 'all';
  if (key === 'page') return value === '' || value === '1';
  if (key === 'attention') return value !== 'true';
  return value === '';
}

function isDraftSetupAttention(election: MonitoringElection) {
  return election.status === 'draft' && (election.attention === 'No eligible voters' || election.attention === 'No contestants');
}

function attentionHref(election: MonitoringElection) {
  const base = `/admin/elections/${election.id}`;
  if (election.status === 'draft' && election.attention === 'No eligible voters') return `${base}?step=3`;
  if (election.status === 'draft' && election.attention === 'No contestants') return `${base}?step=2`;
  if (election.status === 'closed' || election.status === 'published') return `${base}/results`;
  return base;
}

function attentionAction(election: MonitoringElection) {
  if (isDraftSetupAttention(election)) return 'Resolve setup →';
  if (election.status === 'closed' || election.status === 'published') return 'Review results →';
  return 'View election →';
}

function MetricCard({
  label,
  value,
  detail,
  pressed,
  onClick,
  tone = 'default',
}: {
  label: string;
  value: number;
  detail: ReactNode;
  pressed: boolean;
  onClick: () => void;
  tone?: 'default' | 'live' | 'attention';
}) {
  const toneClass = tone === 'attention' && value > 0
    ? 'border-[1.5px] border-amber-500 bg-yellow-50 hover:border-amber-500'
    : tone === 'live' && value > 0
      ? 'border-emerald-200 hover:border-emerald-300'
      : 'border-slate-200 hover:border-slate-300';

  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`card flex h-full min-w-0 cursor-pointer flex-col text-left transition-[border-color,box-shadow,background-color] hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${tone === 'attention' ? 'focus-visible:outline-amber-800' : 'focus-visible:outline-indigo-700'} !px-[18px] !py-4 ${toneClass} ${pressed && tone !== 'attention' ? 'ring-2 ring-indigo-600 ring-offset-1' : ''}`}
    >
      <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-600">
        {tone === 'live' && <LiveIndicator active={value > 0} />}
        {tone === 'attention' && (
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-amber-700">
            <path fillRule="evenodd" d="M9.1 2.3a1.05 1.05 0 0 1 1.8 0l7.6 13.2a1.05 1.05 0 0 1-.9 1.55H2.4a1.05 1.05 0 0 1-.9-1.55l7.6-13.2ZM10 6.5a.8.8 0 0 0-.8.8v3.9a.8.8 0 1 0 1.6 0V7.3a.8.8 0 0 0-.8-.8Zm0 8.2a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clipRule="evenodd" />
          </svg>
        )}
        <span className="truncate">{label}</span>
      </span>
      <span className={`mt-1 block text-3xl font-bold tabular-nums ${tone === 'attention' && value > 0 ? 'text-amber-800' : 'text-slate-950'}`}>
        {formatCount(value)}
      </span>
      <span className="mt-1 block truncate whitespace-nowrap text-xs leading-5 text-slate-600">{detail}</span>
    </button>
  );
}

export function MonitoringDashboard({ initialData, readOnlyPlatformStaff = false }: { initialData: MonitoringSnapshot; readOnlyPlatformStaff?: boolean }) {
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const snapshotUrl = queryString ? `/api/admin/monitoring?${queryString}` : '/api/admin/monitoring';
  const currentFilters = Object.fromEntries(searchParams.entries());
  const [data, setData] = useState(initialData);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [error, setError] = useState('');
  const lastQuery = useRef(queryString);
  const requestId = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    setData(initialData);
    setStale(false);
    setError('');
    lastQuery.current = queryString;
  }, [initialData]);

  const loadSnapshot = useCallback(async (url: string, kind: 'filter' | 'refresh') => {
    if (kind === 'refresh' && (activeRequest.current || document.visibilityState === 'hidden')) return;
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    const currentRequestId = ++requestId.current;
    if (kind === 'filter') setFiltering(true);
    else setRefreshing(true);
    try {
      const response = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' }, signal: controller.signal });
      if (!response.ok) throw new Error(response.status === 401 ? 'Your session has expired. Sign in again to resume monitoring.' : kind === 'filter' ? 'Could not load this election filter. Showing the previous list.' : 'Could not refresh election data. Showing the last successful snapshot.');
      const snapshot = await response.json() as MonitoringSnapshot;
      if (currentRequestId !== requestId.current) return;
      setData(snapshot);
      setStale(false);
      setError('');
    } catch (cause) {
      if (controller.signal.aborted || currentRequestId !== requestId.current) return;
      setStale(true);
      setError(cause instanceof Error ? cause.message : 'Could not refresh election data.');
    } finally {
      if (currentRequestId === requestId.current) {
        activeRequest.current = null;
        setFiltering(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (lastQuery.current === queryString) return;
    lastQuery.current = queryString;
    void loadSnapshot(snapshotUrl, 'filter');
  }, [loadSnapshot, queryString, snapshotUrl]);

  const refresh = useCallback(() => loadSnapshot(snapshotUrl, 'refresh'), [loadSnapshot, snapshotUrl]);

  useEffect(() => {
    const timer = window.setInterval(() => { void refresh(); }, MONITORING_REFRESH_MS.statusAndParticipation);
    const onVisibility = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, [refresh]);

  function updateKpiFilter(next: { status?: string; attention?: boolean } | null) {
    const currentParams = new URLSearchParams(queryString);
    const isAlreadySelected = next?.status !== undefined
      ? currentParams.get('status') === next.status && currentParams.get('attention') !== 'true'
      : next?.attention !== undefined && currentParams.get('attention') === 'true';
    const params = next === null ? new URLSearchParams() : currentParams;
    if (next) {
      // KPI cards are mutually exclusive; keep the detailed filters while switching cards.
      params.delete('status');
      params.delete('attention');
      params.delete('page');
      if (isAlreadySelected) {
        // Clicking the active card again returns to the unfiltered KPI list.
      } else if (next.status !== undefined) {
        if (next.status !== 'all') params.set('status', next.status);
      } else if (next.attention) {
        params.set('attention', 'true');
      }
    }
    const query = params.toString();
    const href = query ? `/admin?${query}` : '/admin';
    if (href === (window.location.pathname + window.location.search)) return;
    window.history.pushState(null, '', href);
  }

  function resetFilters() {
    window.history.pushState(null, '', '/admin');
  }

  const activeFilters = Object.entries(currentFilters).some(([key, value]) => !isDefaultFilterValue(key, value));
  const allSelected = !activeFilters;
  const liveSelected = searchParams.get('status') === 'live';
  const publishedSelected = searchParams.get('status') === 'published';
  const attentionSelected = searchParams.get('attention') === 'true';

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2"><h2 className="font-semibold text-slate-900">Election overview</h2><HelpTip label="Election overview">Select a summary card to filter the election list. Requiring attention highlights elections with setup or warning issues; open the suggested action on the affected election to resolve them.</HelpTip></div>
      <section aria-label="Election summary" className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Total elections"
          value={data.summary.total}
          detail={<>{formatCount(data.summary.draft)} Draft <span aria-hidden="true">·</span> {formatCount(data.summary.scheduled)} Scheduled <span aria-hidden="true">·</span> {formatCount(data.summary.live)} Live <span aria-hidden="true">·</span> {formatCount(data.summary.closed)} Closed <span aria-hidden="true">·</span> {formatCount(data.summary.published)} Published</>}
          pressed={allSelected}
          onClick={() => updateKpiFilter(null)}
        />
        <MetricCard
          label="Live now"
          value={data.summary.live}
          detail="Voting windows currently open"
          pressed={liveSelected}
          tone="live"
          onClick={() => updateKpiFilter({ status: liveSelected ? 'all' : 'live' })}
        />
        <MetricCard
          label="Requiring attention"
          value={data.summary.attention}
          detail="Warning or setup issue"
          pressed={attentionSelected}
          tone="attention"
          onClick={() => updateKpiFilter({ attention: !attentionSelected })}
        />
        <MetricCard
          label="Published"
          value={data.summary.published}
          detail={<>{formatCount(data.summary.eligibleEntries)} voter entries <span aria-hidden="true">·</span> {formatCount(data.summary.noVotes)} empty</>}
          pressed={publishedSelected}
          onClick={() => updateKpiFilter({ status: publishedSelected ? 'all' : 'published' })}
        />
      </section>
      {error && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500" aria-live="polite">
          Last successful refresh: {formatInTimeZone(data.refreshedAt, 'Africa/Lagos')} WAT
          {stale && <span className="ml-2 font-semibold text-amber-800">Update failed</span>}
        </p>
        <button type="button" className="btn btn-secondary btn-sm !min-h-9 !border-slate-300 !bg-white !py-1" onClick={() => void refresh()} disabled={refreshing || filtering}>
          {refreshing ? 'Refreshing…' : 'Refresh now'}
        </button>
      </div>

      <form key={queryString} method="get" className="card min-w-0 space-y-4 sm:!p-5">
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0">
            <label className="label" htmlFor="monitor-q">Search title or ID</label>
            <div className="relative">
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500">
                <circle cx="8.75" cy="8.75" r="5.75" /><path d="m13 13 4 4" strokeLinecap="round" />
              </svg>
              <input id="monitor-q" className="input min-w-0 pl-9" name="q" defaultValue={currentFilters.q} maxLength={100} />
            </div>
          </div>
          <div className="min-w-0">
            <label className="label" htmlFor="monitor-status">Lifecycle</label>
            <select id="monitor-status" className="input min-w-0" name="status" defaultValue={currentFilters.status || 'all'}>{statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          </div>
          <div className="min-w-0">
            <label className="label" htmlFor="monitor-type">Election type</label>
            <select id="monitor-type" className="input min-w-0" name="type" defaultValue={currentFilters.type || ''}><option value="">All types</option><option value="candidate">Candidate</option><option value="poll">Poll</option></select>
          </div>
          <div className="min-w-0">
            <label className="label" htmlFor="monitor-manager">Election Manager</label>
            <select id="monitor-manager" className="input min-w-0" name="manager" defaultValue={currentFilters.manager || ''}><option value="">All managers</option>{data.managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}</select>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
          <div className="min-w-[9.25rem] flex-1">
            <label className="label" htmlFor="monitor-open-from">Opening from</label>
            <input id="monitor-open-from" className="input min-w-0" type="date" name="opensFrom" defaultValue={currentFilters.opensFrom} />
          </div>
          <div className="min-w-[9.25rem] flex-1">
            <label className="label" htmlFor="monitor-close-to">Closing through</label>
            <input id="monitor-close-to" className="input min-w-0" type="date" name="closesTo" defaultValue={currentFilters.closesTo} />
          </div>
          <div className="grid w-[14.5rem] min-w-0 grid-cols-2 gap-2">
            <div className="min-w-0">
              <label className="label whitespace-nowrap" htmlFor="turnout-min">Turnout min %</label>
              <input id="turnout-min" className="input min-w-0 px-2.5" type="number" name="turnoutMin" min="0" max="100" step="0.1" defaultValue={currentFilters.turnoutMin} />
            </div>
            <div className="min-w-0">
              <label className="label whitespace-nowrap" htmlFor="turnout-max">Turnout max %</label>
              <input id="turnout-max" className="input min-w-0 px-2.5" type="number" name="turnoutMax" min="0" max="100" step="0.1" defaultValue={currentFilters.turnoutMax} />
            </div>
          </div>
          <div className="ml-auto flex w-full min-w-0 flex-wrap items-center justify-end gap-2 sm:w-auto">
            <label className="flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap text-sm">
              <input className="h-5 w-5 accent-indigo-700" type="checkbox" name="attention" value="true" defaultChecked={currentFilters.attention === 'true'} />
              Needs attention
            </label>
            <button type="button" className="btn btn-secondary btn-sm min-h-10 shrink-0 whitespace-nowrap" disabled={!activeFilters} onClick={resetFilters}>
              Reset
            </button>
            <button className="btn btn-primary btn-sm min-h-10 shrink-0 whitespace-nowrap" type="submit">Apply filters</button>
          </div>
        </div>
      </form>

      {data.elections.length === 0 ? <div className="card text-center text-sm text-slate-700">No elections match these filters.</div> : <ul className="space-y-3">
        {data.elections.map((election) => {
          const ballotDetail = election.status === 'live' || election.status === 'scheduled' || election.status === 'draft'
            ? 'Results pending close'
            : election.resultState;
          return (
            <li key={election.id}>
              <article className="card group relative isolate space-y-3 transition duration-150 hover:border-indigo-400 hover:shadow-md !p-4 sm:!p-5">
                {!readOnlyPlatformStaff && <Link href={`/admin/elections/${election.id}`} aria-label={`Open election ${election.title}`} className="absolute inset-0 z-10 rounded-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700">
                  <span className="sr-only">Open election {election.title}</span>
                </Link>}
                <div className="pointer-events-none relative z-20 space-y-3">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2">
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-bold text-slate-950 group-hover:text-indigo-800">{election.title}</h2>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono" title={election.id}>ID: {election.id.slice(0, 8)}…</span>
                          <CopyButton value={election.id} label="Copy election ID" className="pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700" />
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2"><StatusBadge value={election.status} /><StatusBadge value={election.type} /></div>
                  </div>

                  <div className="grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
                    <p className="flex min-w-0 items-start gap-2">
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"><rect x="2.75" y="4" width="14.5" height="13" rx="2" /><path d="M6.5 2.5v3M13.5 2.5v3M3 7.5h14" strokeLinecap="round" /></svg>
                      <span className="min-w-0">{formatInTimeZone(election.opensAt, election.timezone)} – {formatInTimeZone(election.closesAt, election.timezone)} <span className="text-xs text-slate-500">({election.timezone})</span></span>
                    </p>
                    <p className="flex min-w-0 items-start gap-2">
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"><circle cx="7" cy="6" r="3" /><path d="M1.75 16c.45-2.5 2.3-4 5.25-4s4.8 1.5 5.25 4M13 4a3 3 0 0 1 0 5.8M14 12c2.1.35 3.4 1.7 3.8 4" strokeLinecap="round" /></svg>
                      <span className="min-w-0">Managers: {election.managers || 'Not assigned'}</span>
                    </p>
                  </div>

                  {(election.status === 'live' || election.status === 'scheduled') && (
                    <ElectionCountdown opensAt={election.opensAt} closesAt={election.closesAt} status="open" serverNow={data.serverNow} timezone={election.timezone} />
                  )}

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-700 sm:grid-cols-4 sm:px-4">
                    <p><span className="block text-xs text-slate-500">Eligible voters</span><span className="font-semibold tabular-nums">{formatCount(election.eligible)}</span></p>
                    <p><span className="block text-xs text-slate-500">Participated</span><span className="font-semibold tabular-nums">{formatCount(election.participated)}</span></p>
                    <p><span className="block text-xs text-slate-500">Turnout</span><span className="font-semibold tabular-nums">{election.turnout}%</span></p>
                    <p><span className="block text-xs text-slate-500">Ballot records</span><span className="font-semibold tabular-nums">{formatCount(election.ballotCount)}</span><span className="block text-[11px] leading-snug text-slate-500">{ballotDetail}</span></p>
                  </div>

                  {election.attention && (
                    <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
                      <p className="flex min-w-0 items-start gap-2 font-medium">
                        <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"><path fillRule="evenodd" d="M9.1 2.3a1.05 1.05 0 0 1 1.8 0l7.6 13.2a1.05 1.05 0 0 1-.9 1.55H2.4a1.05 1.05 0 0 1-.9-1.55l7.6-13.2ZM10 6.5a.8.8 0 0 0-.8.8v3.9a.8.8 0 1 0 1.6 0V7.3a.8.8 0 0 0-.8-.8Zm0 8.2a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clipRule="evenodd" /></svg>
                        <span className="min-w-0"><strong>Attention:</strong> {election.attention}{isDraftSetupAttention(election) ? ' · Resolve before launch.' : ''}</span>
                      </p>
                      {!readOnlyPlatformStaff && <Link href={attentionHref(election)} className="pointer-events-auto relative z-30 shrink-0 whitespace-nowrap font-semibold text-amber-900 underline decoration-amber-500 underline-offset-2 hover:text-amber-950">
                        {attentionAction(election)}
                      </Link>}
                    </div>
                  )}
                </div>
              </article>
            </li>
          );
        })}
      </ul>}
      <nav className="flex items-center justify-between gap-3" aria-label="Election pages">
        <span className="text-sm text-slate-600">Page {data.page} of {data.totalPages} · {data.total} election(s)</span>
        <div className="flex gap-2">
          {data.page > 1 && <Link className="btn btn-secondary btn-sm" href={pageUrl(queryString, data.page - 1)}>Previous</Link>}
          {data.page < data.totalPages && <Link className="btn btn-secondary btn-sm" href={pageUrl(queryString, data.page + 1)}>Next</Link>}
        </div>
      </nav>
    </div>
  );
}

function pageUrl(queryString: string, page: number) {
  const params = new URLSearchParams(queryString);
  params.set('page', String(page));
  return `/admin?${params.toString()}`;
}
