import { describe, expect, it } from 'vitest';
import { geofenceCheck, makePass, makePresenceCookie, passElectionId, presenceSatisfies, readPresenceCookie, verifyPass } from '@/lib/venue';
import { qrMatrix } from '@/lib/qr';

const SECRET = 'venue-secret-0123456789';
const E1 = '11111111-2222-3333-4444-555555555555';
const E2 = '99999999-2222-3333-4444-555555555555';

describe('rotating pass', () => {
  const t0 = 1_800_000_000_000;
  it('accepts current and previous window only', () => {
    const { pass } = makePass(SECRET, E1, t0);
    expect(verifyPass(SECRET, E1, pass, t0)).toBe(true);
    expect(verifyPass(SECRET, E1, pass, t0 + 45_000)).toBe(true);
    expect(verifyPass(SECRET, E1, pass, t0 + 90_000)).toBe(false);
  });
  it('rejects another election, another secret and tampering', () => {
    const { pass } = makePass(SECRET, E1, t0);
    expect(verifyPass(SECRET, E2, pass, t0)).toBe(false);
    expect(verifyPass('other-secret-0123456789', E1, pass, t0)).toBe(false);
    expect(verifyPass(SECRET, E1, pass.slice(0, -2) + 'ff', t0)).toBe(false);
    expect(passElectionId(pass)).toBe(E1);
  });
  it('fits in a small QR code', () => {
    const { pass } = makePass(SECRET, E1, t0);
    const m = qrMatrix(`https://ballot.example.com/vote/p/${pass}`);
    expect(m.length).toBeLessThanOrEqual(57); // <= version 10
  });
});

describe('presence cookie', () => {
  it('binds to the election and expires', () => {
    const k = 'cookie-key-0123456789';
    const c = makePresenceCookie(k, E1, false, 1000);
    expect(readPresenceCookie(k, c, E1, 2000)).toMatchObject({ electionId: E1, geoOk: false });
    expect(readPresenceCookie(k, c, E2, 2000)).toBeNull();
    expect(readPresenceCookie(k, c, E1, 1000 + 16 * 60_000)).toBeNull();
    expect(readPresenceCookie(k, undefined, E1)).toBeNull();
  });
  it('geofence elections need a geo-upgraded cookie', () => {
    const k = 'cookie-key-0123456789';
    const plain = readPresenceCookie(k, makePresenceCookie(k, E1, false), E1);
    const geo = readPresenceCookie(k, makePresenceCookie(k, E1, true), E1);
    expect(presenceSatisfies(plain, false)).toBe(true);
    expect(presenceSatisfies(plain, true)).toBe(false);
    expect(presenceSatisfies(geo, true)).toBe(true);
    expect(presenceSatisfies(null, false)).toBe(false);
  });
});

describe('geofence', () => {
  const venue = { lat: 7.7337, lng: 8.5121, radiusM: 150 };
  it('inside / outside / inaccurate', () => {
    expect(geofenceCheck(venue, { lat: 7.7338, lng: 8.5122, accuracyM: 20 }).ok).toBe(true);
    expect(geofenceCheck(venue, { lat: 7.75, lng: 8.53, accuracyM: 20 })).toEqual({ ok: false, reason: 'outside' });
    expect(geofenceCheck(venue, { lat: 7.7337, lng: 8.5121, accuracyM: 500 })).toEqual({ ok: false, reason: 'inaccurate' });
  });
});
