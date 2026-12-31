import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getAdminUser, hasPlatformPermission, requireSystemAdminOrganisationAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { billingReceipts } from '@/lib/db/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getAdminUser();
  if (!user || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return new NextResponse(null, { status: 404 });
  }
  const [receipt] = await getDb().select().from(billingReceipts).where(eq(billingReceipts.id, id)).limit(1);
  if (!receipt) return new NextResponse(null, { status: 404 });
  if (user.role === 'platform_staff') {
    // Platform billing reviewers must be able to inspect the evidence they are
    // assigned to review; organisation ownership checks do not apply to them.
    const canView = await hasPlatformPermission(user, 'platform.billing.view')
      || await hasPlatformPermission(user, 'platform.billing.finance_review')
      || await hasPlatformPermission(user, 'platform.billing.final_decision');
    if (!canView) return new NextResponse(null, { status: 404 });
  } else if (user.role !== 'super_admin') {
    try {
      await requireSystemAdminOrganisationAction(receipt.organisationId, 'organisation.payments.manage');
      if (receipt.uploadedByAdminId !== user.id) return new NextResponse(null, { status: 404 });
    } catch {
      return new NextResponse(null, { status: 404 });
    }
  }
  const extension = receipt.contentType === 'image/png' ? 'png' : receipt.contentType === 'image/webp' ? 'webp' : 'jpg';
  return new NextResponse(new Uint8Array(Buffer.from(receipt.contentBase64, 'base64')), {
    headers: {
      'Content-Type': receipt.contentType,
      'Content-Disposition': `${new URL(request.url).searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="receipt.${extension}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
