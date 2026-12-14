import { NextResponse } from 'next/server';
import { isChristmasBrandingActive, msUntilNextLagosMidnight } from '@/lib/seasonal-branding';

export const dynamic = 'force-dynamic';

export async function GET() {
  const now = new Date();
  return NextResponse.json({
    christmas: isChristmasBrandingActive(now),
    refreshInMs: msUntilNextLagosMidnight(now),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
