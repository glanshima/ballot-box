import { randomBytes } from 'node:crypto';
import { requireSecret, signPayload, verifyPayload } from './crypto';

export const PIN_SETUP_COOKIE = 'bb_pin_setup';
export const PIN_SETUP_TTL_SECONDS = 5 * 60;

type PinSetupGrant = {
  purpose: 'voter-pin-setup';
  electionId: string;
  voterId: string;
  mode: 'set' | 'change';
  exp: number;
  nonce: string;
};

export function makePinSetupGrant(electionId: string, voterId: string, mode: 'set' | 'change') {
  const claims: PinSetupGrant = {
    purpose: 'voter-pin-setup', electionId, voterId, mode,
    exp: Date.now() + PIN_SETUP_TTL_SECONDS * 1000,
    nonce: randomBytes(12).toString('base64url'),
  };
  return signPayload(claims, requireSecret('CLAIM_SESSION_SECRET'));
}

export function readPinSetupGrant(raw: string | undefined, electionId: string): PinSetupGrant | null {
  if (!raw) return null;
  const grant = verifyPayload<PinSetupGrant>(raw, requireSecret('CLAIM_SESSION_SECRET'));
  if (!grant || grant.purpose !== 'voter-pin-setup' || grant.electionId !== electionId || grant.exp <= Date.now()) return null;
  return grant;
}

export const pinSetupCookieHeader = (value: string | null) =>
  `${PIN_SETUP_COOKIE}=${value ?? ''}; Path=/api/vote/claim/pin; HttpOnly; ${process.env.NODE_ENV === 'production' ? 'Secure; ' : ''}SameSite=Strict; Max-Age=${value ? PIN_SETUP_TTL_SECONDS : 0}`;
