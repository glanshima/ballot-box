import { NextResponse } from 'next/server';
import { importVoters } from '@/lib/actions/voters';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => null) as { csv?: unknown; countryCode?: unknown } | null;
  if (typeof body?.csv !== 'string') return NextResponse.json({ ok: false, message: 'Invalid CSV upload.' }, { status: 400 });
  const result = await importVoters(id, body.csv, typeof body.countryCode === 'string' ? body.countryCode : undefined);
  // A partial import is a completed request with an actionable result body; keep it 2xx
  // so upload clients can display imported counts and the recovery reference.
  const partial = (result.importedCount ?? 0) > 0 && !result.ok;
  return NextResponse.json(result, { status: result.ok || partial ? 200 : 400, headers: { 'Cache-Control': 'no-store' } });
}
