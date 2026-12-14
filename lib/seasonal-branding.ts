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
