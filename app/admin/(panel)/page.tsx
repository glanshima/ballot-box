
import Link from 'next/link';
import { LocalTime } from '@/components/LocalTime';
import { StatusBadge } from '@/components/StatusBadge';
import { HelpTip } from '@/components/HelpTip';
import { ElectionCountdown } from '@/components/ElectionCountdown';
import { LiveResultsRefresh } from '@/components/LiveResultsRefresh';
import { isSuper, requireAdminPage } from '@/lib/authz';
import { listAllElections, listElectionsForAdmin } from '@/lib/db/queries';
import { getDb } from '@/lib/db/client';
import { nominations, nominees, optionSuggestions, voters } from '@/lib/db/schema';
import { and, count, eq, inArray, sql } from 'drizzle-orm';
export const metadata = { title: 'Elections' };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = 'all' } = await searchParams;
  const user = await requireAdminPage();
  const all = isSuper(user) ? await listAllElections() : await listElectionsForAdmin(user.id);
  const counts = { all: all.length, open: all.filter((e) => e.status === 'open').length, draft: all.filter((e) => e.status === 'draft').length, closed: all.filter((e) => e.status === 'closed' || e.status === 'published').length };
  const list = status === 'open' || status === 'draft' ? all.filter((e) => e.status === status) : status === 'closed' ? all.filter((e) => e.status === 'closed' || e.status === 'published') : all;
  const db = getDb();
  const ids = list.map((e) => e.id);
  const [voterTotals, pendingNominations, pendingNominees, pendingSuggestions] = ids.length ? await Promise.all([
    db.select({ id: voters.electionId, total: count(), cast: sql<number>`coalesce(sum(case when ${voters.hasVoted} then 1 else 0 end), 0)` }).from(voters).where(inArray(voters.electionId, ids)).groupBy(voters.electionId),
    db.select({ id: nominations.electionId, total: count() }).from(nominations).where(and(inArray(nominations.electionId, ids), eq(nominations.status, 'pending'))).groupBy(nominations.electionId),
    db.select({ id: nominees.electionId, total: count() }).from(nominees).where(and(inArray(nominees.electionId, ids), inArray(nominees.status, ['ready', 'accepted']))).groupBy(nominees.electionId),
    db.select({ id: optionSuggestions.electionId, total: count() }).from(optionSuggestions).where(and(inArray(optionSuggestions.electionId, ids), eq(optionSuggestions.status, 'pending'))).groupBy(optionSuggestions.electionId),
  ]) : [[], [], [], []];
  const participation = new Map(voterTotals.map((row) => [row.id, { total: Number(row.total), cast: Number(row.cast) }]));
  const pending = new Map<string, number>();
  for (const row of pendingNominations) pending.set(row.id, (pending.get(row.id) ?? 0) + Number(row.total));
  for (const row of pendingNominees) pending.set(row.id, (pending.get(row.id) ?? 0) + Number(row.total));
  for (const row of pendingSuggestions) pending.set(row.id, (pending.get(row.id) ?? 0) + Number(row.total));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-start gap-2"><h1 className="text-2xl font-bold tracking-tight text-slate-900">Elections &amp; polls</h1><HelpTip label="Election list">Each card shows its status, ballot type, and voting window. Draft elections can still be configured; launching locks their setup.</HelpTip></div>
          <p className="mt-1 text-sm text-slate-600">
            {list.length} {list.length === 1 ? 'election' : 'elections'} available
          </p>
        </div>
        {isSuper(user) && (
          <Link href="/admin/elections/new" className="btn btn-primary">
            + New election
          </Link>
        )}
      </div>

      <nav aria-label="Filter elections" className="flex flex-wrap gap-2">
        {([['all', 'All', counts.all], ['open', 'Open', counts.open], ['draft', 'Draft', counts.draft], ['closed', 'Closed & Published', counts.closed]] as const).map(([key, label, total]) => <Link key={key} href={key === 'all' ? '/admin' : `/admin?status=${key}`} aria-current={status === key ? 'page' : undefined} className={`min-h-11 rounded-full border px-4 py-2 text-sm font-semibold ${status === key ? 'border-indigo-800 bg-indigo-800 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{label} <span className="tabular-nums">{total}</span></Link>)}
      </nav>
      {list.some((e) => e.status === 'open') && <div className="flex justify-end"><LiveResultsRefresh label="Dashboard updates in" /></div>}
      {list.length === 0 ? (
        <div className="card border-dashed py-12 text-center">
          <p className="text-sm font-medium text-slate-800">
            {isSuper(user)
              ? 'No elections created yet.'
              : 'You have not been assigned to any election yet.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isSuper(user)
              ? 'Create your first election or poll to configure options and invite voters.'
              : 'Ask the super admin to assign you to an election.'}
          </p>
          {isSuper(user) && (
            <Link href="/admin/elections/new" className="btn btn-primary mt-4">
              Create first election
            </Link>
          )}
        </div>
      ) : (
        <ul className="space-y-3">
          {list.map((e) => (
            <li key={e.id}>
              <Link
                href={`/admin/elections/${e.id}`}
                className="card group block transition duration-150 hover:border-indigo-400 hover:shadow-md"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-base font-bold text-slate-900 transition group-hover:text-indigo-800">
                      {e.title}
                    </span>
                    <StatusBadge value={e.status} />
                    <StatusBadge value={e.type} />
                  </div>
                  <span className="text-xs font-semibold text-indigo-700 opacity-0 transition group-hover:opacity-100">
                    Manage →
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-600">
                  <span className="font-medium text-slate-700">Window:</span>{' '}
                  <LocalTime iso={e.opensAt.toISOString()} /> → <LocalTime iso={e.closesAt.toISOString()} />
                </p>
                <ElectionCountdown className="mt-1" opensAt={e.opensAt.toISOString()} closesAt={e.closesAt.toISOString()} status={e.status} />
                <p className="mt-1 text-xs text-slate-600">{participation.get(e.id)?.total ?? 0} eligible · {participation.get(e.id)?.cast ?? 0} votes cast{(e.nominationsEnabled || e.nominationMode === 'member') ? ` · ${pending.get(e.id) ?? 0} pending nomination(s) or suggestions` : ''}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
