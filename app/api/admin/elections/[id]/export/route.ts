import { NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit';
import { electionFor, getAdminUser } from '@/lib/authz';
import { loadResultsForViewer, resultsToCsv, sha256Hex } from '@/lib/results';
import { loadPublishedRunoffResults } from '@/lib/runoff-results';
import { errorPayload } from '@/lib/errors/catalogue';
import { logUnexpectedError } from '@/lib/errors/diagnostics';

export const dynamic = 'force-dynamic';

/** Results CSV + SHA-256 of the exact bytes returned (header + audit log). Read-only. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const user = await getAdminUser();
    if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    const election = await electionFor(user, id);
    if (!election) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });

  const res = await loadResultsForViewer(id, 'admin');
  if (!res.ok) return NextResponse.json(errorPayload('RES_NOT_AVAILABLE'), { status: res.status, headers: { 'Cache-Control': 'no-store' } });

  const publishedRunoffs = await loadPublishedRunoffResults(id);
  const csv = resultsToCsv(res.election, res.results, publishedRunoffs);
  const hash = sha256Hex(csv);
  await logAudit({ actor: user.email, action: 'results.export', electionId: id, meta: { sha256: hash } });

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="results-${id}.csv"`,
      'X-Content-SHA256': hash,
      'Cache-Control': 'no-store',
    },
  });
  } catch (error) {
    const referenceId = logUnexpectedError('results.export.csv', error);
    return NextResponse.json(errorPayload('RES_EXPORT_FAILED', { referenceId }), { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
