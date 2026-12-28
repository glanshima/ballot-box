import { NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit';
import { electionFor, getAdminUser } from '@/lib/authz';
import { reconcileElection } from '@/lib/integrity';
import { buildResultsPdf, pdfResponseBody } from '@/lib/pdf';
import { checkLimit } from '@/lib/ratelimit';
import { loadResultsForViewer, loadResultsPublishedAt, resultsPayloadHash } from '@/lib/results';
import { loadPublishedRunoffResults } from '@/lib/runoff-results';
import { loadPdfBranding } from '@/lib/pdf-branding';
import { errorPayload } from '@/lib/errors/catalogue';
import { logUnexpectedError } from '@/lib/errors/diagnostics';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function loadCandidateImage(url: string): Promise<{ bytes: Uint8Array; contentType: 'image/png' | 'image/jpeg' } | null> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    const response = await fetch(parsed, { signal: AbortSignal.timeout(5000), redirect: 'error', cache: 'no-store' });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (contentType !== 'image/png' && contentType !== 'image/jpeg') return null;
    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (declaredLength > 2 * 1024 * 1024) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > 2 * 1024 * 1024) return null;
    return { bytes, contentType };
  } catch { return null; }
}

/** Results PDF with turnout, tallies, reconciliation and the results payload hash. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const requestedLayout = new URL(req.url).searchParams.get('layout');
    const layout = requestedLayout === 'compact' ? 'compact' : 'photos';
    const user = await getAdminUser();
    if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    const election = await electionFor(user, id);
    if (!election) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    if (!(await checkLimit('api', user.email))) {
      return NextResponse.json(errorPayload('SYS_RATE_LIMITED'), { status: 429, headers: { 'Cache-Control': 'no-store' } });
    }

    const res = await loadResultsForViewer(id, 'admin');
    if (!res.ok) return NextResponse.json(errorPayload('RES_NOT_AVAILABLE'), { status: res.status, headers: { 'Cache-Control': 'no-store' } });

    const integrity = await reconcileElection(id);
    const exportedAt = new Date();
    const [runoffs, publishedAt] = await Promise.all([loadPublishedRunoffResults(id), loadResultsPublishedAt(id)]);
    const hash = resultsPayloadHash(id, res.results, runoffs);
    const candidateImages: Record<string, { bytes: Uint8Array; contentType: 'image/png' | 'image/jpeg' }> = {};
    if (layout === 'photos') {
      const candidates = [...res.results.positions.flatMap((position) => position.options), ...runoffs.flatMap((runoff) => runoff.rounds.flatMap((round) => round.candidates))];
      const unique = [...new Map(candidates.filter((candidate) => !!candidate.imageUrl).map((candidate) => [candidate.optionId, candidate])).values()];
      await Promise.all(unique.map(async (candidate) => {
        if (!candidate.imageUrl) return;
        const image = await loadCandidateImage(candidate.imageUrl);
        if (image) candidateImages[candidate.optionId] = image;
      }));
    }
    const pdf = await buildResultsPdf({
      electionId: id,
      title: res.election.title,
      status: res.election.status,
      results: res.results,
      runoffs,
      publishedAt,
      integrity,
      exportedBy: user.email,
      exportedAt,
      branding: await loadPdfBranding(res.election),
      layout,
      candidateImages,
    });
    await logAudit({
      actor: user.email,
      action: 'results.export_pdf',
      electionId: id,
      meta: { sha256: hash, integrity: integrity.ok },
    });

    return new NextResponse(pdfResponseBody(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="results-${id}-${layout}.pdf"`,
        'X-Content-SHA256': hash,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    const referenceId = logUnexpectedError('results.export.pdf', error);
    return NextResponse.json(errorPayload('RES_EXPORT_FAILED', { referenceId }), { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
