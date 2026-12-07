import { asc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { electionFor, getAdminUser } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { options } from '@/lib/db/schema';
import { buildBallotOptionsPdf, pdfResponseBody } from '@/lib/pdf';
import { loadPdfBranding } from '@/lib/pdf-branding';
import { checkLimit } from '@/lib/ratelimit';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Download a shareable ballot preview. Admin-only fields are never queried or exported. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getAdminUser();
  if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const election = await electionFor(user, id);
  if (!election) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await checkLimit('api', user.email))) return NextResponse.json({ error: 'Too many exports. Please wait a minute.' }, { status: 429 });

  const ballotOptions = await getDb().select({ label: options.label, position: options.position })
    .from(options).where(eq(options.electionId, id)).orderBy(asc(options.sortOrder));
  const pdf = await buildBallotOptionsPdf({
    electionTitle: election.title,
    electionType: election.type,
    positions: election.nominationPositions,
    options: ballotOptions,
    branding: await loadPdfBranding(election),
  });
  await logAudit({ actor: user.email, action: 'options.export_pdf', electionId: id, meta: { optionCount: ballotOptions.length } });
  const filename = `ballot-options-${id}.pdf`;
  return new NextResponse(pdfResponseBody(pdf), { headers: {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'private, no-store',
  } });
}
