import Link from 'next/link';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { verifyOrganisationContext } from '@/lib/organisation-context-token';
import { HelpTip } from '@/components/HelpTip';
import { MonitoringDashboard } from '@/components/MonitoringDashboard';
import { hasPlatformPermission, requireAdminPage } from '@/lib/authz';
import { getMonitoringSnapshot, type MonitoringFilters } from '@/lib/monitoring';
import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, organisations } from '@/lib/db/schema';

export const metadata = { title: 'Election monitoring' };

type SearchParams = Record<string, string | string[] | undefined>;
const one = (params: SearchParams, key: string) => typeof params[key] === 'string' ? params[key] as string : '';
const num = (value: string) => value && Number.isFinite(Number(value)) ? Number(value) : undefined;

export default async function Dashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const user = await requireAdminPage();
  if (user.role !== 'super_admin' && user.role !== 'platform_staff') {
    const now = new Date();
    const assignments = await getDb().select({ id: adminOrganisationAssignments.organisationId })
      .from(adminOrganisationAssignments).innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
      .where(and(eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.status, 'active'), eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now), or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now))));
    const selected = verifyOrganisationContext((await cookies()).get('ballotbox_active_organisation')?.value);
    if (assignments.length > 1 && (!selected || !assignments.some((item) => item.id === selected))) redirect('/admin/select-organisation');
  }
  if (user.role === 'platform_staff') {
    const canViewElections = await hasPlatformPermission(user, 'platform.elections.view');
    const canViewBilling = await hasPlatformPermission(user, 'platform.billing.view') || await hasPlatformPermission(user, 'platform.billing.finance_review') || await hasPlatformPermission(user, 'platform.billing.final_decision');
    if (!canViewElections && canViewBilling) redirect('/admin/billing');
    if (!canViewElections) redirect('/admin/access-denied?reason=permission');
  }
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
  const now = new Date();
  const organisationRoles = user.role === 'super_admin' || user.role === 'platform_staff' ? [] : await getDb().select({ role: adminOrganisationAssignments.role }).from(adminOrganisationAssignments)
    .innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.status, 'active'), eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now), or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now))));
  const canCreateElection = user.role === 'super_admin' || organisationRoles.some((assignment) => assignment.role === 'system_admin' || assignment.role === 'election_manager');
  const data = await getMonitoringSnapshot(user, filters);
  const helpText = 'Summary cards cover your full authorized scope; filters affect only the list. Eligible voter entries may count the same person in multiple elections.';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-2xl font-bold tracking-tight text-slate-950">Election monitoring</h1><HelpTip label="Monitoring scope details" ariaLabel="Monitoring scope details" openOnHover dark>{helpText}</HelpTip></div>
        </div>
        {canCreateElection && <Link href="/admin/elections/new" className="btn btn-primary">+ New election</Link>}
      </div>
      <MonitoringDashboard initialData={data} readOnlyPlatformStaff={user.role === 'platform_staff'} />
    </div>
  );
}
