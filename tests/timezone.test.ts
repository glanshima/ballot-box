import { describe, expect, it } from 'vitest';
import { dateTimeInputValue, DEFAULT_ELECTION_TIMEZONE, isValidTimeZone, localDateTimeInZone } from '@/lib/timezone';

describe('election timezone handling', () => {
  it('defaults to the configured Lagos timezone', () => {
    expect(DEFAULT_ELECTION_TIMEZONE).toBe('Africa/Lagos');
  });

  it('validates timezone identifiers and converts Lagos wall time to an instant', () => {
    expect(isValidTimeZone('Africa/Lagos')).toBe(true);
    expect(isValidTimeZone('Africa/Not-A-Place')).toBe(false);
    expect(localDateTimeInZone('2026-01-01T12:00', 'Africa/Lagos').toISOString()).toBe('2026-01-01T11:00:00.000Z');
  });

  it('formats a stored instant back into the election timezone', () => {
    expect(dateTimeInputValue(new Date('2026-01-01T11:00:00.000Z'), 'Africa/Lagos')).toBe('2026-01-01T12:00');
  });

  it('rejects nonexistent wall times during a daylight-saving transition', () => {
    expect(() => localDateTimeInZone('2026-03-08T02:30', 'America/New_York')).toThrow(/does not exist/);
  });

  it('converts a valid wall time using the zone rules at that date', () => {
    expect(localDateTimeInZone('2026-01-10T12:30', 'America/New_York').toISOString()).toBe('2026-01-10T17:30:00.000Z');
  });
});
