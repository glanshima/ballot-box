import { ExportResults } from '@/components/ExportResults';
import { ResultsImageExport } from '@/components/ResultsImageExport';
import { ResultsView } from '@/components/ResultsView';
import { ResultsVerificationStrip } from '@/components/ResultsVerificationStrip';
import { requireElectionPage } from '@/lib/authz';
import { loadResultsForViewer, loadResultsPublishedAt, resultsPayloadHash } from '@/lib/results';
import { loadPublishedRunoffResults } from '@/lib/runoff-results';
import { HelpTip } from '@/components/HelpTip';
import { TieManagement } from '@/components/TieManagement';
import { getDb } from '@/lib/db/client';
import { runoffRounds, tieResolutions } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { LiveResultsRefresh } from '@/components/LiveResultsRefresh';
import { ElectionCountdown } from '@/components/ElectionCountdown';
import { getDatabaseNow } from '@/lib/db/server-time';
import { MONITORING_REFRESH_MS } from '@/lib/monitoring-config';
import { formatInTimeZone } from '@/lib/timezone';

export const metadata = { title: 'Results' };
export const dynamic = 'force-dynamic';

/** Read-only for everyone: no code path in the app modifies ballots. */
export default async function ResultsTab({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { election } = await requireElectionPage(id, 'election.results.view');
  const serverNow = await getDatabaseNow();
  const res = await loadResultsForViewer(id, 'admin');

  if (!res.ok) {
    return (
      <div className="space-y-4"><div className="flex items-center gap-2"><h2 className="text-lg font-bold">Results</h2><HelpTip label="Results visibility">Draft results are hidden. While voting is open, only admins can view results when live results are enabled. After voting closes, admins can review results; the super admin publishes them and chooses whether the public can see them.</HelpTip></div><div className="card text-center text-slate-700">
        <p className="font-medium">Results are hidden.</p>
        <p className="mt-1 text-sm">
          {election.status === 'draft' && <>Voting has not started. <a href={`/admin/elections/${id}`} className="font-semibold text-indigo-800 underline">Complete election setup</a> when you are ready.</>}
          {election.status === 'open' && (election.liveResults ? 'Not available.' : 'They become visible once voting has closed. (Live results are off for this election.)')}
        </p>
      </div></div>
    );
  }

  const [resolutions, rounds, runoffs, publishedAt] = await Promise.all([
    getDb().select().from(tieResolutions).where(eq(tieResolutions.electionId, id)),
    getDb().select().from(runoffRounds).where(eq(runoffRounds.electionId, id)).orderBy(runoffRounds.roundNumber),
    loadPublishedRunoffResults(id),
    loadResultsPublishedAt(id),
  ]);
  const hash = resultsPayloadHash(id, res.results, runoffs);
  const now = serverNow;
  const liveRunoff = rounds.find((round) => (round.status === 'scheduled' || round.status === 'open') && now >= round.opensAt && now < round.closesAt);
  const shouldAutoRefresh = (election.status === 'open' && election.liveResults) || !!liveRunoff;

  return (
    <div className="space-y-6">
      {election.status === 'open' && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Live view: voting is still open, so these numbers are not final.</p>}
      {shouldAutoRefresh && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 p-3">
        {liveRunoff ? <div><p className="text-sm font-semibold text-indigo-950">Runoff voting is live; its results are provisional.</p><p className="text-xs">Runoff times: {formatInTimeZone(liveRunoff.opensAt, election.timezone)} – {formatInTimeZone(liveRunoff.closesAt, election.timezone)} ({election.timezone})</p><ElectionCountdown opensAt={liveRunoff.opensAt.toISOString()} closesAt={liveRunoff.closesAt.toISOString()} status="scheduled" serverNow={serverNow.toISOString()} timezone={election.timezone} /></div>
          : <><p className="text-xs">Election timezone: {election.timezone}</p><ElectionCountdown opensAt={election.opensAt.toISOString()} closesAt={election.closesAt.toISOString()} status={election.status} serverNow={serverNow.toISOString()} timezone={election.timezone} /></>}
        <LiveResultsRefresh intervalSeconds={liveRunoff ? MONITORING_REFRESH_MS.runoffResults / 1000 : MONITORING_REFRESH_MS.statusAndParticipation / 1000} />
      </div>}
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold">Results</h2><HelpTip label="Results and outcome">While voting remains open, leaders are provisional. A tie at the available-seat cutoff does not produce a winner; assigned election managers can record a permitted resolution or run a separate runoff, then publish that position’s outcome.</HelpTip></div>
      <ResultsVerificationStrip status={res.election.status} publishedAt={publishedAt} timezone={res.election.timezone} hash={hash} runoffCount={runoffs.length} />
      <ResultsView results={res.results} runoffs={runoffs} published={election.status === 'published'} />
      <TieManagement election={election} results={res.results} resolutions={resolutions} rounds={rounds} />
      <ExportResults electionId={id} />
      <ResultsImageExport title={res.election.title} results={res.results} runoffs={runoffs} hash={hash} status={res.election.status} publishedAt={publishedAt} timezone={res.election.timezone} orgName={res.election.brandingOrgName} />
    </div>
  );
}
