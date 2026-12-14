/**
 * Seasonal BallotBox brand treatment.
 * Use Lagos time so every visitor sees the same Nigeria-based seasonal dates.
 */
export function isChristmasBrandingActive(date: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);

  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);

  return (month === 12 && day >= 10) || (month === 1 && day <= 5);
}

/** Milliseconds to the next midnight in Lagos, calculated from server time. */
export function msUntilNextLagosMidnight(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos', year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  return Math.max(1000, Date.UTC(year, month - 1, day + 1) - 60 * 60 * 1000 - now.getTime() + 1000);
}
