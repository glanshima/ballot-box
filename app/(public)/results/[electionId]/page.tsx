import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ResultsImageExport } from '@/components/ResultsImageExport';
import { ResultsView } from '@/components/ResultsView';
import { VoterHeader } from '@/components/VoterHeader';
import { isUuid } from '@/lib/db/queries';
import { loadResultsForViewer, resultsPayloadHash } from '@/lib/results';
import { getElection } from '@/lib/db/queries';
import { PublicRunoffResults } from '@/components/PublicRunoffResults';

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
      <ResultsView results={res.results} published viewer="public" />
      <PublicRunoffResults electionId={electionId} />
      <div className="mt-6">
        <ResultsImageExport
          title={res.election.title}
          results={res.results}
          hash={resultsPayloadHash(electionId, res.results)}
          orgName={res.election.brandingOrgName}
        />
      </div>
    </main>
  );
}
