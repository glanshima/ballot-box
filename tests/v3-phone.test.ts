import { describe, expect, it } from 'vitest';
import { normalisePhone, parseIdentifier } from '@/lib/phone';
import { parseVoterCsv } from '@/lib/csv';

describe('phone', () => {
  it('normalises Nigerian local and international forms', () => {
    expect(normalisePhone('0803 123 4567', '234')).toEqual({ ok: true, e164: '+2348031234567' });
    expect(normalisePhone('+234 803-123-4567', '')).toEqual({ ok: true, e164: '+2348031234567' });
    expect(normalisePhone('002348031234567', '')).toEqual({ ok: true, e164: '+2348031234567' });
  });
  it('rejects bad input', () => {
    expect(normalisePhone('0803', '234').ok).toBe(false);
    expect(normalisePhone('0803123456', '').ok).toBe(false); // no default code
    expect(normalisePhone('abc', '234').ok).toBe(false);
    expect(normalisePhone('8031234567', '234').ok).toBe(false);
  });
  it('classifies identifiers by syntax only', () => {
    process.env.DEFAULT_COUNTRY_CALLING_CODE = '234';
    expect(parseIdentifier(' A@X.com ')).toEqual({ kind: 'email', value: 'a@x.com' });
    expect(parseIdentifier('08031234567')).toEqual({ kind: 'phone', value: '+2348031234567' });
    expect(parseIdentifier('nonsense')).toBeNull();
  });
  it('csv: email-only, phone-only, both, dupes across columns, and rows with neither', () => {
    const rows = parseVoterCsv('email,phone,name\na@x.com,,A\n,08031234567,B\nc@x.com,08039999999,C\n,,D\nd@x.com,+2348031234567,E\n', new Set(), '234');
    expect(rows.map((r) => r.status)).toEqual(['valid', 'valid', 'valid', 'invalid', 'duplicate']);
    expect(rows[1]).toMatchObject({ email: null, phone: '+2348031234567' });
  });
  it('csv: existing phone is flagged', () => {
    const rows = parseVoterCsv('email,phone\n,08031234567\n', new Set(['+2348031234567']), '234');
    expect(rows[0]!.status).toBe('existing');
  });
});
