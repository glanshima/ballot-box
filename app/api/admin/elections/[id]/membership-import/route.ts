import { NextResponse } from 'next/server';
import { importMemberships } from '@/lib/actions/membership';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => null) as { csv?: unknown; countryCode?: unknown } | null;
  if (typeof body?.csv !== 'string') return NextResponse.json({ ok: false, message: 'Invalid CSV upload.' }, { status: 400 });
  const result = await importMemberships(id, body.csv, typeof body.countryCode === 'string' ? body.countryCode : undefined);
  return NextResponse.json(result, { status: result.ok ? 200 : 400, headers: { 'Cache-Control': 'no-store' } });
}
