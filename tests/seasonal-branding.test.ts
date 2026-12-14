import { describe, expect, it } from 'vitest';
import { isChristmasBrandingActive } from '../lib/seasonal-branding';

describe('Christmas seasonal branding', () => {
  it('activates at midnight on 10 December in Lagos', () => {
    expect(isChristmasBrandingActive(new Date('2026-12-09T22:59:00.000Z'))).toBe(false);
    expect(isChristmasBrandingActive(new Date('2026-12-09T23:00:00.000Z'))).toBe(true);
  });

  it('remains active through 5 January in Lagos', () => {
    expect(isChristmasBrandingActive(new Date('2027-01-05T22:59:00.000Z'))).toBe(true);
    expect(isChristmasBrandingActive(new Date('2027-01-05T23:00:00.000Z'))).toBe(false);
  });

  it('stays off outside the seasonal window', () => {
    expect(isChristmasBrandingActive(new Date('2026-06-25T12:00:00.000Z'))).toBe(false);
    expect(isChristmasBrandingActive(new Date('2026-12-09T12:00:00.000Z'))).toBe(false);
    expect(isChristmasBrandingActive(new Date('2027-01-06T12:00:00.000Z'))).toBe(false);
  });
});
