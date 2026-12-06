import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomInt,
  scrypt as scryptCb,
  timingSafeEqual,
} from 'node:crypto';

/** Constant-time string comparison that tolerates different lengths. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) {
    // Still burn a comparison so length mismatch is not a faster path.
    timingSafeEqual(ab, ab);
    return false;
  }
  return timingSafeEqual(ab, bb);
}

function secret(name: 'HASH_PEPPER' | 'APP_ENCRYPTION_KEY' | 'CLAIM_SESSION_SECRET' | 'VENUE_PASS_SECRET'): string {
  const v = process.env[name];
  if (!v || v.length < 16) throw new Error(`${name} is not set (min 16 characters).`);
  return v;
}

/** HMAC-SHA256 hex. Used for OTPs and identifier hashes (low-entropy secrets: never plain SHA-256). */
export function hmacHex(key: string, data: string): string {
  return createHmac('sha256', key).update(data, 'utf8').digest('hex');
}

export const pepperHmac = (data: string) => hmacHex(secret('HASH_PEPPER'), data);

/** HMAC of a normalised email/phone, scoped to one election. */
export const identifierHash = (electionId: string, identifier: string) => pepperHmac(`id|${electionId}|${identifier}`);

/** HMAC of an OTP, bound to election + identifier so a code cannot be replayed elsewhere. */
export const otpHash = (electionId: string, identifier: string, code: string) =>
  pepperHmac(`otp|${electionId}|${identifier}|${code}`);

/** 6-digit numeric OTP from a CSPRNG (never Math.random). */
export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

// ---------- Access codes (scrypt) ----------

export const ACCESS_CODE_CHARSET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const ACCESS_CODE_LENGTH = 10;

export function generateAccessCode(): string {
  let out = '';
  for (let i = 0; i < ACCESS_CODE_LENGTH; i++) out += ACCESS_CODE_CHARSET[randomInt(0, ACCESS_CODE_CHARSET.length)];
  return out;
}

/** Uppercase and strip spaces/dashes so "ab23-cd 45xy" matches. */
export const normaliseAccessCode = (raw: string) => raw.toUpperCase().replace(/[\s-]+/g, '');

const SCRYPT = { N: 2 ** 14, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;

function scrypt(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** `salt:hash` (hex), random 16-byte salt, N=2^14 r=8 p=1. */
export async function hashAccessCode(code: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(normaliseAccessCode(code), salt);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyAccessCode(code: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(normaliseAccessCode(code), Buffer.from(saltHex, 'hex'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Pre-computed hash used to keep timing equal when the identifier is unknown. */
let dummy: Promise<string> | undefined;
export function verifyDummyAccessCode(code: string): Promise<boolean> {
  dummy ??= hashAccessCode('DUMMYDUMMY');
  return dummy.then((h) => verifyAccessCode(code, h)).then(() => false);
}

export type VoterPinPolicy = { pattern: 'numeric' | 'alphanumeric'; length: number };

export function isVoterPinValid(pin: string, policy: VoterPinPolicy): boolean {
  if (!Number.isInteger(policy.length) || policy.length < 4 || policy.length > 8) return false;
  const pattern = policy.pattern === 'numeric' ? '0-9' : 'A-Za-z0-9';
  return new RegExp(`^[${pattern}]{${policy.length}}$`).test(pin);
}

/** Voter PINs use the election's configured pattern and length, with the same slow salted hash as access codes. */
export function hashVoterPin(pin: string, policy: VoterPinPolicy): Promise<string> {
  if (!isVoterPinValid(pin, policy)) throw new Error('PIN does not match the election PIN requirements.');
  return hashAccessCode(pin);
}

// ---------- AES-256-GCM (shared link re-display, venue secret) ----------

function decodeAesKey(raw: string, name: string): Buffer {
  // Accept 64 hex chars, or base64 of 32 bytes.
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error(`${name} must decode to exactly 32 bytes.`);
  return key;
}

function aesKey(): Buffer {
  return decodeAesKey(secret('APP_ENCRYPTION_KEY'), 'APP_ENCRYPTION_KEY');
}

/** Previous key is decryption-only, allowing ciphertext to survive a planned key rotation. */
function previousAesKeys(): Buffer[] {
  const raw = process.env.APP_ENCRYPTION_KEY_PREVIOUS;
  if (!raw) return [];
  return raw.split(',').map((candidate) => decodeAesKey(candidate.trim(), 'APP_ENCRYPTION_KEY_PREVIOUS'));
}

/** Output: base64url(iv).base64url(tag).base64url(ciphertext) */
export function encrypt(plain: string, key: Buffer = aesKey()): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString('base64url')).join('.');
}

export function decrypt(blob: string, key?: Buffer): string {
  const [iv, tag, ct] = blob.split('.').map((p) => Buffer.from(p ?? '', 'base64url'));
  if (!iv || !tag || !ct || iv.length !== 12 || tag.length !== 16) throw new Error('Malformed ciphertext.');
  const keys = key ? [key] : [aesKey(), ...previousAesKeys()];
  let lastError: unknown;
  for (const candidate of keys) {
    try {
      const d = createDecipheriv('aes-256-gcm', candidate, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Unable to decrypt data.');
}

export { secret as requireSecret };

// ---------- Signed payloads (claim session, presence cookie) ----------

/** `base64url(json).hmac` — compact signed token. Caller must check `exp`. */
export function signPayload(payload: Record<string, unknown>, key: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${hmacHex(key, body)}`;
}

export function verifyPayload<T extends Record<string, unknown>>(token: string, key: string): T | null {
  const i = token.lastIndexOf('.');
  if (i < 1) return null;
  const body = token.slice(0, i);
  if (!safeEqual(token.slice(i + 1), hmacHex(key, body))) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}
