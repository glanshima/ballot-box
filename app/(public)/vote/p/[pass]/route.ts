import { NextResponse } from 'next/server';
import { decrypt, requireSecret } from '@/lib/crypto';
import { getElection } from '@/lib/db/queries';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { makePresenceCookie, passElectionId, PRESENCE_COOKIE, PRESENCE_TTL_SECONDS, verifyPass } from '@/lib/venue';

export const dynamic = 'force-dynamic';

/**
 * Venue QR landing. A valid, current pass sets the presence cookie (bound to the ELECTION only,
 * never to a voter) and sends the person on to the shared link when it exists.
 */
export async function GET(request: Request, ctx: { params: Promise<{ pass: string }> }) {
  const { pass } = await ctx.params;
  const url = new URL(request.url);
  const back = (path: string) => NextResponse.redirect(new URL(path, url), { headers: { 'Cache-Control': 'no-store' } });

  if (!(await checkLimitProd('passRedeemIp', getClientIp(request.headers)))) return back('/vote/p/expired');
  const electionId = passElectionId(pass);
  const election = electionId ? await getElection(electionId) : null;
  if (!election || election.votingLocation !== 'venue_only' || election.status !== 'open' || !election.venueSecretEnc) return back('/vote/p/expired');
  if (!verifyPass(decrypt(election.venueSecretEnc), election.id, pass)) return back('/vote/p/expired');

  const target = election.sharedVotingEnabled && election.publicVoteTokenEnc ? `/vote/s/${decrypt(election.publicVoteTokenEnc)}` : '/vote/p/ok';
  const res = back(target);
  res.cookies.set(PRESENCE_COOKIE, makePresenceCookie(requireSecret('VENUE_PASS_SECRET'), election.id, false), {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: PRESENCE_TTL_SECONDS,
  });
  return res;
}
