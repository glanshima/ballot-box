import { NextResponse } from 'next/server';
import { cookieFrom, forbidden, json, NO_STORE, originOk, tooMany } from '@/lib/claim-http';
import { requireSecret } from '@/lib/crypto';
import { getElection } from '@/lib/db/queries';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { presenceSchema } from '@/lib/validators';
import { geofenceCheck, makePresenceCookie, PRESENCE_COOKIE, PRESENCE_TTL_SECONDS, readPresenceCookie } from '@/lib/venue';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';

/**
 * Optional geofence (second layer). Coordinates and IP are used only inside this request:
 * they are never stored or logged. The only trace is the pass/fail bit in the signed cookie.
 */
export async function POST(request: Request) {
  try {
    if (!originOk(request)) return forbidden();
    if (!(await checkLimitProd('presenceIp', getClientIp(request.headers)))) return tooMany();
    const body = presenceSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ error: 'Invalid request.' }, 400);
    const { electionId, lat, lng, accuracy } = body.data;
    if (!(await checkLimitProd('presenceElection', electionId))) return tooMany();

    const election = await getElection(electionId);
    if (!election || election.votingLocation !== 'venue_only' || !election.requireGeofence || election.venueLat == null || election.venueLng == null) {
      return json({ error: 'Not available.' }, 404);
    }
    const key = requireSecret('VENUE_PASS_SECRET');
    // The QR pass is the main gate: the geofence only upgrades an existing presence cookie.
    if (!readPresenceCookie(key, cookieFrom(request, PRESENCE_COOKIE), election.id)) {
      return json({ error: 'Scan the code currently on the screen first.', code: 'presence_required' }, 403);
    }
    const radiusM = election.venueRadiusM ?? 150;
    const r = geofenceCheck({ lat: election.venueLat, lng: election.venueLng, radiusM }, { lat, lng, accuracyM: accuracy });
    if (!r.ok) {
      return json({ ok: false, reason: r.reason, error: r.reason === 'inaccurate' ? 'Your location is not accurate enough. Move outdoors or ask your election officer for help.' : 'You do not appear to be at the venue. Ask your election officer for help.' }, 403);
    }
    const res = NextResponse.json({ ok: true }, { headers: NO_STORE });
    res.cookies.set(PRESENCE_COOKIE, makePresenceCookie(key, election.id, true), { httpOnly: true, secure: true, sameSite: 'strict', path: '/', maxAge: PRESENCE_TTL_SECONDS });
    return res;
  } catch (error) {
    return json(unexpectedApiError('vote.presence', error), 500);
  }
}
