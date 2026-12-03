import { NextResponse } from 'next/server';
import { getAdminUser } from '@/lib/authz';
import { exportMembershipRows } from '@/lib/actions/membership';
import { logAudit } from '@/lib/audit';
import { decryptMembershipNumber } from '@/lib/membership/identity';
import { toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAdminUser();
  if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const { id } = await params;
  try {
    const rows = await exportMembershipRows(id);
    const body = toCsv([
      ['membershipNumber', 'fullName', 'email', 'phone', 'status'],
      ...rows.map((r) => [decryptMembershipNumber(r.membershipNumberEnc), r.fullName, r.email, r.phone, r.status]),
    ]);
    await logAudit({ actor: user.email, action: 'membership.export', electionId: id, meta: { count: rows.length } });
    return new NextResponse(body, { headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="membership-register-${id}.csv"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    } });
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
}
