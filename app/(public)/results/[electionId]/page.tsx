import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ResultsImageExport } from '@/components/ResultsImageExport';
import { ResultsView } from '@/components/ResultsView';
import { VoterHeader } from '@/components/VoterHeader';
import { isUuid } from '@/lib/db/queries';
import { loadResultsForViewer, loadResultsPublishedAt, resultsPayloadHash } from '@/lib/results';
import { getElection } from '@/lib/db/queries';
import { loadPublishedRunoffResults } from '@/lib/runoff-results';
import { ResultsVerificationStrip } from '@/components/ResultsVerificationStrip';

// Published results are immutable, so cache the page (ISR). publishElection()
// calls revalidatePath() so a previously cached "not available" page is replaced.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Results' };

export default async function PublicResults({ params, searchParams }: { params: Promise<{ electionId: string }>; searchParams: Promise<{ view?: string }> }) {
  const { electionId } = await params;
  const { view } = await searchParams;
  if (!isUuid(electionId)) notFound();
  const election = await getElection(electionId);
  if (!election || (view === 'outcome' ? !election.sharingCategories?.outcome : !election.sharingCategories?.results)) notFound();
  // Public viewer only: visible solely when status = published AND results_public = true.
  // Otherwise 404 (the API returns 403): never reveals that the election exists.
  const res = await loadResultsForViewer(electionId, 'public');
  if (!res.ok) notFound();
  const [runoffs, publishedAt] = await Promise.all([
    loadPublishedRunoffResults(electionId),
    loadResultsPublishedAt(electionId),
  ]);
  const hash = resultsPayloadHash(electionId, res.results, runoffs);
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <VoterHeader
        title={`${res.election.title} · Official results`}
        brandingMode={res.election.brandingMode}
        logoLayout={res.election.brandingLogoLayout}
        bannerUrl={res.election.brandingBannerUrl}
        leftLogoUrl={res.election.brandingLeftLogoUrl}
        rightLogoUrl={res.election.brandingRightLogoUrl}
        orgName={res.election.brandingOrgName}
        orgAddress={res.election.brandingOrgAddress}
        orgPhone={res.election.brandingOrgPhone}
        orgEmail={res.election.brandingOrgEmail}
        orgWebsite={res.election.brandingOrgWebsite}
      />
      <ResultsVerificationStrip status={res.election.status} publishedAt={publishedAt} timezone={res.election.timezone} hash={hash} runoffCount={runoffs.length} />
      <ResultsView results={res.results} runoffs={runoffs} published viewer="public" />
      <div className="mt-6">
        <ResultsImageExport
          title={res.election.title}
          results={res.results}
          runoffs={runoffs}
          hash={hash}
          status={res.election.status}
          publishedAt={publishedAt}
          timezone={res.election.timezone}
          orgName={res.election.brandingOrgName}
          layout="photos"
        />
      </div>
    </main>
  );
}
