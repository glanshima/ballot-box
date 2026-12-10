import Link from 'next/link';
import { HelpTip } from '@/components/HelpTip';
import { MonitoringDashboard } from '@/components/MonitoringDashboard';
import { requireAdminPage, isSuper } from '@/lib/authz';
import { getMonitoringSnapshot, type MonitoringFilters } from '@/lib/monitoring';

export const metadata = { title: 'Election monitoring' };

type SearchParams = Record<string, string | string[] | undefined>;
const one = (params: SearchParams, key: string) => typeof params[key] === 'string' ? params[key] as string : '';
const num = (value: string) => value && Number.isFinite(Number(value)) ? Number(value) : undefined;

export default async function Dashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const user = await requireAdminPage();
  const filters: MonitoringFilters = {
    status: one(params, 'status') || 'all',
    type: one(params, 'type') === 'candidate' || one(params, 'type') === 'poll' ? one(params, 'type') as 'candidate' | 'poll' : undefined,
    q: one(params, 'q') || undefined,
    manager: one(params, 'manager') || undefined,
    opensFrom: one(params, 'opensFrom') || undefined,
    closesTo: one(params, 'closesTo') || undefined,
    turnoutMin: num(one(params, 'turnoutMin')),
    turnoutMax: num(one(params, 'turnoutMax')),
    attention: one(params, 'attention') === 'true',
    page: num(one(params, 'page')) ?? 1,
  };
  const data = await getMonitoringSnapshot(user, filters);
  const refreshParams = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== false) refreshParams.set(key, String(value));
  const refreshUrl = `/api/admin/monitoring?${refreshParams.toString()}`;
  const helpText = `This dashboard covers ${isSuper(user) ? 'all elections system-wide' : 'the elections assigned to you'}. Summary metrics cover your full authorized scope; filters affect only the list. Participation counts never reveal vote choices, and candidate-level live results follow each election’s results policy. Metrics are computed on the server.`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-2xl font-bold tracking-tight text-slate-950">Election monitoring</h1><HelpTip label="Monitoring dashboard">{helpText}</HelpTip></div>
        </div>
        {isSuper(user) && <Link href="/admin/elections/new" className="btn btn-primary">+ New election</Link>}
      </div>
      <MonitoringDashboard initialData={data} refreshUrl={refreshUrl} filters={Object.fromEntries(Object.entries(params).map(([key,value]) => [key, typeof value === 'string' ? value : '']))} />
    </div>
  );
}
