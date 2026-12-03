import { NextResponse } from 'next/server';
import { electionFor, getAdminUser } from '@/lib/authz';
import { decrypt } from '@/lib/crypto';
import { makePass } from '@/lib/venue';

export const dynamic = 'force-dynamic';

/** Authenticated (manager or super admin) endpoint the venue screen polls for the current rotating pass. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getAdminUser();
  if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const election = await electionFor(user, id);
  if (!election) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (election.votingLocation !== 'venue_only' || !election.venueSecretEnc) return NextResponse.json({ error: 'Venue-only voting is not enabled.' }, { status: 409 });
  if (election.status !== 'open') return NextResponse.json({ error: 'The election is not open.' }, { status: 409 });
  const { pass, expiresInSeconds } = makePass(decrypt(election.venueSecretEnc), election.id);
  const base = (process.env.APP_URL ?? '').replace(/\/+$/, '');
  return NextResponse.json({ url: `${base}/vote/p/${pass}`, expiresInSeconds }, { headers: { 'Cache-Control': 'no-store' } });
}
