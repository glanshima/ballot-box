import { after } from 'next/server';
import { cookieFrom, forbidden, json, originOk, tooMany } from '@/lib/claim-http';
import { identifierHash } from '@/lib/crypto';
import { parseIdentifier } from '@/lib/phone';
import { checkLimitProd, getClientIp } from '@/lib/ratelimit';
import { claimStartSchema } from '@/lib/validators';
import { findVoter, GENERIC_UNAVAILABLE, presenceOk, PRESENCE_COOKIE, requestOtp, resolveSharedElection, verificationOptions } from '@/lib/vote-claim';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const NOT_AVAILABLE = { error: 'This link is not available.' };

export async function POST(request: Request) {
  try {
    if (!originOk(request)) return forbidden();
    if (!(await checkLimitProd('claimIdentifyIp', getClientIp(request.headers)))) return tooMany();

    const body = claimStartSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ error: 'Invalid request.' }, 400);
    const { token, identifier, action, channel } = body.data;

    const election = await resolveSharedElection(token);
    if (!election) return json(NOT_AVAILABLE, 404);
    if (election.voterVerificationMethod !== 'legacy') return json({ error: 'Use this election’s membership verification flow.' }, 403);
    if (!(await checkLimitProd('claimElection', election.id))) return tooMany();

    const id = parseIdentifier(identifier);
    if (!id) return json({ error: 'Enter a valid email address or phone number.' }, 400);

    // Venue-only: presence is required to START verification (also stops remote OTP/SMS spam).
    // A live per-voter override is accepted; the response is identical either way.
    const cookie = cookieFrom(request, PRESENCE_COOKIE);
    let present = await presenceOk(election, cookie);
    if (!present) present = await presenceOk(election, cookie, (await findVoter(election.id, id))?.id);
    if (!present) return json({ error: 'Scan the code currently on the screen at the venue.', code: 'presence_required' }, 403);

    if (action === 'options') {
      const o = verificationOptions(election, id);
      return json({ ok: true, otpChannels: o.otpChannels, accessCode: true });
    }

    if (!channel) return json({ error: 'Choose how to receive the code.' }, 400);
    const ih = identifierHash(election.id, id.value);
    if (!(await checkLimitProd('claimOtpIp', getClientIp(request.headers))) || !(await checkLimitProd('claimOtpIdentifier', `${election.id}:${ih}`))) return tooMany();

    const { result, deliver } = await requestOtp(election, id, channel);
    if (result.status === 'unavailable') return json({ ok: false, message: GENERIC_UNAVAILABLE }, 200);
    if (result.status === 'cooldown') return tooMany();
    // Delivery happens after the response so known and unknown identifiers return in similar time.
    if (deliver) after(() => deliver().catch(() => console.error('[claim] otp delivery failed')));
    return json({ ok: true, message: "If this address or number is registered, we've sent a code." });
  } catch {
    console.error('[claim/start] unexpected error');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
