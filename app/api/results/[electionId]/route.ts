import { NextResponse } from 'next/server';
import { getAdminUser, electionFor } from '@/lib/authz';
import { isUuid } from '@/lib/db/queries';
import { checkLimit, getClientIp } from '@/lib/ratelimit';
import { loadResultsForViewer, loadResultsPublishedAt, resultsPayloadHash } from '@/lib/results';
import { loadPublishedRunoffResults } from '@/lib/runoff-results';
import { errorPayload } from '@/lib/errors/catalogue';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, ctx: { params: Promise<{ electionId: string }> }) {
  try {
    const { electionId } = await ctx.params;
    if (!isUuid(electionId)) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    if (!(await checkLimit('api', getClientIp(request.headers)))) {
      return NextResponse.json(errorPayload('SYS_RATE_LIMITED'), { status: 429, headers: { 'Cache-Control': 'no-store' } });
    }

  // "admin" viewer = super admin, or a delegated admin assigned to this election.
  const user = await getAdminUser();
  const isAdmin = !!user && !!(await electionFor(user, electionId));

  const res = await loadResultsForViewer(electionId, isAdmin ? 'admin' : 'public');
  if (!res.ok) {
    // 403 (not 404) for existing-but-hidden, as specified; same body either way.
    return NextResponse.json(res.status === 403 ? errorPayload('RES_NOT_AVAILABLE') : { error: 'Not found' }, { status: res.status, headers: { 'Cache-Control': 'no-store' } });
  }

  const cacheable = res.election.status === 'published' && res.election.resultsPublic && !isAdmin;
  const [publishedRunoffs, publishedAt] = await Promise.all([
    loadPublishedRunoffResults(electionId),
    loadResultsPublishedAt(electionId),
  ]);
  const resultsHash = resultsPayloadHash(electionId, res.results, publishedRunoffs);
  return NextResponse.json(
    { title: res.election.title, status: res.election.status, publishedAt, resultsHash, publishedRunoffs, ...res.results },
    { headers: { 'Cache-Control': cacheable ? 'public, s-maxage=3600, stale-while-revalidate=86400' : 'private, no-store' } },
  );
  } catch (error) {
    return NextResponse.json(unexpectedApiError('results.load', error), { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
