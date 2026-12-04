/**
 * Phone / email normalisation. Small internal util (no dependency).
 * DEFAULT_COUNTRY_CALLING_CODE (e.g. "234") applies to numbers with a single leading 0.
 * Two voters in one election cannot share a phone number (unique index).
 */
export const normaliseEmail = (raw: string) => raw.trim().toLowerCase();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const looksLikeEmail = (raw: string) => EMAIL_RE.test(raw.trim());

export type PhoneResult = { ok: true; e164: string } | { ok: false; error: string };

/** CSVs often contain phone cells exported by spreadsheets as e.g. 7041234567.00. */
export function normaliseCsvPhone(raw: string, defaultCode = process.env.DEFAULT_COUNTRY_CALLING_CODE ?? ''): PhoneResult {
  const cleaned = raw.trim().replace(/\.0+$/, '').replace(/[\s\-().]/g, '');
  if (!cleaned || cleaned.startsWith('+') || cleaned.startsWith('00')) return normalisePhone(cleaned, defaultCode);
  if (!/^\d+$/.test(cleaned)) return normalisePhone(cleaned, defaultCode);
  const code = defaultCode.replace(/\D/g, '');
  if (!code) return normalisePhone(cleaned, defaultCode);
  if (cleaned.startsWith('0')) return normalisePhone(cleaned, code);
  // CSV numbers without a prefix are interpreted in the explicitly selected country.
  const international = cleaned.startsWith(code) ? `+${cleaned}` : `+${code}${cleaned}`;
  return normalisePhone(international, code);
}

export function normalisePhone(raw: string, defaultCode = process.env.DEFAULT_COUNTRY_CALLING_CODE ?? ''): PhoneResult {
  let s = raw.trim().replace(/[\s\-().]/g, '');
  if (!s) return { ok: false, error: 'Phone number is empty.' };
  if (!/^\+?\d+$/.test(s)) return { ok: false, error: `"${raw}" contains invalid characters.` };

  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  else if (!s.startsWith('+') && s.startsWith('0')) {
    const code = defaultCode.replace(/\D/g, '');
    if (!code) return { ok: false, error: `"${raw}" is a local number but DEFAULT_COUNTRY_CALLING_CODE is not set.` };
    s = `+${code}${s.slice(1)}`;
  } else if (!s.startsWith('+')) {
    return { ok: false, error: `"${raw}" needs a country code (start with + or 00) or a leading 0.` };
  }
  const digits = s.slice(1);
  if (digits.length < 8 || digits.length > 15) return { ok: false, error: `"${raw}" must have 8 to 15 digits after +.` };
  if (digits.startsWith('0')) return { ok: false, error: `"${raw}" has an invalid country code.` };
  return { ok: true, e164: `+${digits}` };
}

/** Syntax-only classification used by the shared-link flow (never by whether the voter exists). */
export type Identifier = { kind: 'email'; value: string } | { kind: 'phone'; value: string };

export function parseIdentifier(raw: string): Identifier | null {
  const t = raw.trim();
  if (!t) return null;
  if (looksLikeEmail(t)) return { kind: 'email', value: normaliseEmail(t) };
  const p = normalisePhone(t);
  return p.ok ? { kind: 'phone', value: p.e164 } : null;
}
