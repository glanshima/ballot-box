import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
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
  const activeOrganisationId = (await cookies()).get('ballotbox_active_organisation')?.value;
  const filters: MonitoringFilters = {
    organisationId: activeOrganisationId,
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
