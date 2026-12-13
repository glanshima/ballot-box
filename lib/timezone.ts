export const DEFAULT_ELECTION_TIMEZONE = 'Africa/Lagos';

const localDateTimePattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
}

/** Convert a wall-clock datetime-local value in an IANA zone to an instant. */
export function localDateTimeInZone(value: string, timeZone: string): Date {
  const match = localDateTimePattern.exec(value);
  if (!match || !isValidTimeZone(timeZone)) throw new Error('Enter a valid date, time, and election timezone.');
  const [, y, mo, d, h, mi] = match;
  const target = { year: Number(y), month: Number(mo), day: Number(d), hour: Number(h), minute: Number(mi) };
  const wallClockMs = Date.UTC(target.year, target.month - 1, target.day, target.hour, target.minute);
  // Reject impossible calendar dates before applying timezone offsets.
  const calendar = new Date(wallClockMs);
  if (calendar.getUTCFullYear() !== target.year || calendar.getUTCMonth() + 1 !== target.month || calendar.getUTCDate() !== target.day || target.hour > 23 || target.minute > 59) {
    throw new Error('Enter a valid local date and time.');
  }

  let candidate = wallClockMs;
  for (let i = 0; i < 4; i += 1) {
    const actual = zonedParts(new Date(candidate), timeZone);
    const representedMs = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const delta = representedMs - wallClockMs;
    if (delta === 0) break;
    candidate -= delta;
  }
  const result = new Date(candidate);
  const actual = zonedParts(result, timeZone);
  if (Object.keys(target).some((key) => actual[key as keyof typeof actual] !== target[key as keyof typeof target])) {
    throw new Error('That local time does not exist in the selected timezone. Choose another time.');
  }
  return result;
}

export function dateTimeInputValue(date: Date, timeZone: string): string {
  const parts = zonedParts(date, timeZone);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}T${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

export function formatInTimeZone(value: Date | string, timeZone: string): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
