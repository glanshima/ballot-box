import { asc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db/client';
import { getElection, isUuid } from '@/lib/db/queries';
import { options } from '@/lib/db/schema';
import { buildBallotOptionsPdf, pdfResponseBody } from '@/lib/pdf';
import { loadPdfBranding } from '@/lib/pdf-branding';
import { checkLimit, getClientIp } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Public, read-only ballot preview PDF; available only when contestant information is shared. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await checkLimit('api', getClientIp(request.headers)))) return NextResponse.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429 });
  const election = await getElection(id);
  if (!election || election.sharingCategories?.contestants !== true) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const ballotOptions = await getDb().select({ label: options.label, position: options.position })
    .from(options).where(eq(options.electionId, id)).orderBy(asc(options.sortOrder));
  const pdf = await buildBallotOptionsPdf({
    electionTitle: election.title,
    electionType: election.type,
    positions: election.nominationPositions,
    options: ballotOptions,
    branding: await loadPdfBranding(election),
  });
  return new NextResponse(pdfResponseBody(pdf), { headers: {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `inline; filename="ballot-options-${id}.pdf"`,
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow',
  } });
}
