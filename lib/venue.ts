import { randomBytes } from 'node:crypto';
import { hmacHex, safeEqual, signPayload, verifyPayload } from './crypto';

export const PASS_WINDOW_SECONDS = 45;
export const PRESENCE_TTL_SECONDS = 15 * 60;
export const OVERRIDE_TTL_MS = 15 * 60 * 1000;

export const newVenueSecret = () => randomBytes(32).toString('base64url');

const windowOf = (nowMs: number, size = PASS_WINDOW_SECONDS) => Math.floor(nowMs / 1000 / size);

/**
 * Rotating QR token: `<electionIdNoDashes>.<window>.<hmac(electionId|window)>`, keyed by the per-election secret.
 * The election id is in the clear only so the server can find the right secret; it is also inside the MAC.
 */
export function makePass(secret: string, electionId: string, nowMs = Date.now(), size = PASS_WINDOW_SECONDS) {
  const w = windowOf(nowMs, size);
  return {
    pass: `${electionId.replace(/-/g, '')}.${w}.${hmacHex(secret, `pass|${electionId}|${w}`)}`,
    expiresInSeconds: size - (Math.floor(nowMs / 1000) % size),
  };
}

/** Election id a pass claims to be for (unverified: only used to look up the secret). */
export function passElectionId(pass: string): string | null {
  const h = pass.split('.')[0] ?? '';
  return /^[0-9a-f]{32}$/i.test(h) ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`.toLowerCase() : null;
}

/** Accepts the current and the previous window only; a pass for another election is rejected. */
export function verifyPass(secret: string, electionId: string, pass: string, nowMs = Date.now(), size = PASS_WINDOW_SECONDS): boolean {
  const [eid, w, mac] = pass.split('.');
  if (!eid || !w || !mac || !/^\d+$/.test(w)) return false;
  if (passElectionId(pass) !== electionId.toLowerCase()) return false;
  const win = Number(w);
  const cur = windowOf(nowMs, size);
  if (win !== cur && win !== cur - 1) return false;
  return safeEqual(mac, hmacHex(secret, `pass|${electionId}|${win}`));
}

// ---- Presence cookie: bound to the election only, never to a voter ----
export const PRESENCE_COOKIE = 'bb_presence';
export type PresenceClaims = { purpose: 'presence'; electionId: string; geoOk: boolean; exp: number };

export function makePresenceCookie(key: string, electionId: string, geoOk: boolean, nowMs = Date.now()) {
  const claims: PresenceClaims = { purpose: 'presence', electionId, geoOk, exp: nowMs + PRESENCE_TTL_SECONDS * 1000 };
  return signPayload(claims, key);
}

export function readPresenceCookie(key: string, token: string | undefined, electionId: string, nowMs = Date.now()): PresenceClaims | null {
  if (!token) return null;
  const c = verifyPayload<PresenceClaims>(token, key);
  if (!c || c.purpose !== 'presence' || c.electionId !== electionId || c.exp <= nowMs) return null;
  return c;
}

/** Cookie carries a geofence pass only if it was set after a successful geofence check. */
export const presenceSatisfies = (c: PresenceClaims | null, requireGeofence: boolean) => !!c && (!requireGeofence || c.geoOk);

// ---- Geofence ----
export function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Pure check. Coordinates are never persisted or logged by callers. */
export function geofenceCheck(
  venue: { lat: number; lng: number; radiusM: number },
  reported: { lat: number; lng: number; accuracyM: number },
): { ok: boolean; reason?: 'outside' | 'inaccurate' } {
  if (!Number.isFinite(reported.accuracyM) || reported.accuracyM > venue.radiusM) return { ok: false, reason: 'inaccurate' };
  return haversineMeters(venue, reported) <= venue.radiusM ? { ok: true } : { ok: false, reason: 'outside' };
}
