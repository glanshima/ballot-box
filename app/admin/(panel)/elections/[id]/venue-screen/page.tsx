import { VenueScreen } from '@/components/VenueScreen';
import { redirectDraftElection } from '@/lib/election-setup-redirect';
import { requireElectionPage } from '@/lib/authz';

export const metadata = { title: 'Venue screen' };

export default async function VenueScreenTab({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { election } = await requireElectionPage(id);
  redirectDraftElection(election.status, id, 4);
  if (election.votingLocation !== 'venue_only') return <p className="card text-sm text-slate-700">Venue-only voting is not enabled. Turn it on in the Access tab (draft only).</p>;
  if (election.status !== 'open') return <p className="card text-sm text-slate-700">The venue screen works while the election is open.</p>;
  return <VenueScreen electionId={id} title={election.title} />;
}
