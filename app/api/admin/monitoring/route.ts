import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, organisations } from '@/lib/db/schema';
import { getAdminUser } from '@/lib/authz';
import { getMonitoringSnapshot, type MonitoringFilters } from '@/lib/monitoring';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await getAdminUser();
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  const params = new URL(request.url).searchParams;
  const number = (name: string) => {
    const value = params.get(name);
    if (value === null || value === '') return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  const requestedOrganisationId = (await cookies()).get('ballotbox_active_organisation')?.value ?? null;
  let activeOrganisationId = requestedOrganisationId;
  if (user.role !== 'super_admin') {
    const now = new Date();
    const assignments = await getDb().select({ id: adminOrganisationAssignments.organisationId })
      .from(adminOrganisationAssignments).innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
      .where(and(eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.status, 'active'), eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now), or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now))));
    if (requestedOrganisationId && !assignments.some((item) => item.id === requestedOrganisationId)) return NextResponse.json({ error: 'Your active organisation assignment has changed. Select an organisation again.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    if (!requestedOrganisationId && assignments.length > 1) return NextResponse.json({ error: 'Select an organisation before refreshing monitoring.' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    if (!requestedOrganisationId && assignments.length === 1) activeOrganisationId = assignments[0]?.id ?? null;
  }
  const filters: MonitoringFilters = {
    organisationId: activeOrganisationId ?? undefined,
    status: params.get('status') ?? 'all',
    type: params.get('type') === 'candidate' || params.get('type') === 'poll' ? params.get('type') as 'candidate' | 'poll' : undefined,
    q: params.get('q') ?? undefined,
    manager: params.get('manager') ?? undefined,
    opensFrom: params.get('opensFrom') ?? undefined,
    closesTo: params.get('closesTo') ?? undefined,
    turnoutMin: number('turnoutMin'),
    turnoutMax: number('turnoutMax'),
    attention: params.get('attention') === 'true',
    page: number('page'),
  };
  try {
    const snapshot = await getMonitoringSnapshot(user, filters);
    return NextResponse.json(snapshot, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json(unexpectedApiError('admin.monitoring.refresh', error), { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
