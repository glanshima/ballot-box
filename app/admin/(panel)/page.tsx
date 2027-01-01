import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { HelpTip } from '@/components/HelpTip';
import { MonitoringDashboard } from '@/components/MonitoringDashboard';
import { hasPlatformPermission, requireAdminPage, isSuper } from '@/lib/authz';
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
  if (user.role === 'platform_staff') {
    const canViewElections = await hasPlatformPermission(user, 'platform.elections.view');
    const canViewBilling = await hasPlatformPermission(user, 'platform.billing.view') || await hasPlatformPermission(user, 'platform.billing.finance_review') || await hasPlatformPermission(user, 'platform.billing.final_decision');
    const hasOrganisationAccess = (await getDb().select({ adminId: adminOrganisationAssignments.adminId }).from(adminOrganisationAssignments)
      .where(and(eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, new Date()), or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, new Date())))).limit(1)).length > 0;
    if (!canViewElections && canViewBilling && !hasOrganisationAccess) redirect('/admin/billing');
    if (!canViewElections && !hasOrganisationAccess) redirect('/admin/access-denied?reason=permission');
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
  const cookieStore = await cookies();
  const requestedOrganisationId = cookieStore.get('ballotbox_active_organisation')?.value ?? null;
  const organisationRoles = isSuper(user) ? [] : await getDb().select({ id: adminOrganisationAssignments.organisationId, role: adminOrganisationAssignments.role })
    .from(adminOrganisationAssignments).innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.status, 'active'), eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now), or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now))));
  const activeAssignment = organisationRoles.find((assignment) => assignment.id === requestedOrganisationId) ?? (organisationRoles.length === 1 ? organisationRoles[0] : null);
  const canCreateElection = isSuper(user) || activeAssignment?.role === 'system_admin' || activeAssignment?.role === 'election_manager';
  if (requestedOrganisationId && !activeAssignment) redirect('/admin/access-denied?reason=assignment');
  if (organisationRoles.length > 1 && !activeAssignment) redirect('/admin/select-organisation');
  const data = await getMonitoringSnapshot(user, { ...filters, organisationId: activeAssignment?.id });
  const helpText = 'Summary cards cover your full authorized scope; filters affect only the list. Eligible voter entries may count the same person in multiple elections.';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-2xl font-bold tracking-tight text-slate-950">Election monitoring</h1><HelpTip label="Monitoring scope details" ariaLabel="Monitoring scope details" openOnHover dark>{helpText}</HelpTip></div>
        </div>
        {canCreateElection && <Link href="/admin/elections/new" className="btn btn-primary">+ New election</Link>}
      </div>
      <MonitoringDashboard initialData={data} readOnlyPlatformStaff={user.role === 'platform_staff' && !activeAssignment} />
    </div>
  );
}
