import { eq } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { VoterHeader } from '@/components/VoterHeader';
import { getDb } from '@/lib/db/client';
import { getElection, isUuid } from '@/lib/db/queries';
import { options } from '@/lib/db/schema';
import { ElectionCountdown } from '@/components/ElectionCountdown';
import { LocalTime } from '@/components/LocalTime';

export const dynamic = 'force-dynamic';

export default async function PublicElectionInfo({ params, searchParams }: { params: Promise<{ electionId: string }>; searchParams: Promise<{ view?: string }> }) {
  const { electionId } = await params;
  const { view } = await searchParams;
  if (!isUuid(electionId)) notFound();
  const election = await getElection(electionId);
  const category = view === 'contestants' ? 'contestants' : 'announcement';
  if (!election || election.sharingCategories?.[category] !== true) notFound();
  const candidates = category === 'contestants' ? await getDb().select({ label: options.label, position: options.position, description: options.description, imageUrl: options.imageUrl }).from(options).where(eq(options.electionId, electionId)) : [];
  return <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
    <VoterHeader title={election.title} brandingMode={election.brandingMode} logoLayout={election.brandingLogoLayout} bannerUrl={election.brandingBannerUrl} leftLogoUrl={election.brandingLeftLogoUrl} rightLogoUrl={election.brandingRightLogoUrl} orgName={election.brandingOrgName} orgAddress={election.brandingOrgAddress} orgPhone={election.brandingOrgPhone} orgEmail={election.brandingOrgEmail} orgWebsite={election.brandingOrgWebsite} />
    <section className="card space-y-2"><p className="text-sm">Voting window: <LocalTime iso={election.opensAt.toISOString()} /> – <LocalTime iso={election.closesAt.toISOString()} /></p><ElectionCountdown opensAt={election.opensAt.toISOString()} closesAt={election.closesAt.toISOString()} status={election.status} /></section>
    {category === 'announcement' ? <section className="card space-y-3"><h1 className="text-xl font-bold">Election announcement</h1>{election.description && <p className="whitespace-pre-line">{election.description}</p>}<p>Voting: {election.status === 'open' ? 'Open' : election.status === 'closed' || election.status === 'published' ? 'Closed' : 'Scheduled'}</p></section> : <section className="card space-y-4"><h1 className="text-xl font-bold">Contestants</h1>{candidates.map((candidate) => <article key={`${candidate.position}:${candidate.label}`} className="border-t pt-3"><h2 className="font-semibold">{candidate.label}</h2>{candidate.position && <p className="text-sm">{candidate.position}</p>}{candidate.description && <p className="mt-1 text-sm">{candidate.description}</p>}</article>)}</section>}
  </main>;
}
