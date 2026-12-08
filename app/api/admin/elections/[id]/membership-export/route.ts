import { NextResponse } from 'next/server';
import { getAdminUser } from '@/lib/authz';
import { exportMembershipRows } from '@/lib/actions/membership';
import { logAudit } from '@/lib/audit';
import { tryDecryptMembershipNumber } from '@/lib/membership/identity';
import { toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAdminUser();
  if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const { id } = await params;
  try {
    const rows = await exportMembershipRows(id);
    const membershipNumbers = rows.map((row) => tryDecryptMembershipNumber(row.membershipNumberEnc));
    if (membershipNumbers.some((number) => number === null)) {
      return NextResponse.json({ error: 'Some membership numbers cannot be decrypted. Restore the original encryption key before exporting the register.' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    }
    const body = toCsv([
      ['membershipNumber', 'memberStatus', 'fullName', 'email', 'phone', 'status', 'relationshipStatus'],
      ...rows.map((r, index) => [membershipNumbers[index]!, r.memberRole === 'spouse' ? 'Spouse' : 'Member', r.fullName, r.email, r.phone, r.status, r.relationshipStatus]),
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
