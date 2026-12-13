'use client';

import { useState } from 'react';
import { DateTimeField } from '@/components/DateTimeField';
import { DEFAULT_ELECTION_TIMEZONE } from '@/lib/timezone';

const zones = ['Africa/Lagos', 'Africa/Accra', 'Africa/Nairobi', 'Africa/Johannesburg', 'UTC', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Tokyo'];

export function ElectionScheduleFields({ opensAt, closesAt, timezone, mode = 'draft', required = true, onTimezoneChange }: {
  opensAt: string;
  closesAt: string;
  timezone?: string;
  mode?: 'draft' | 'extend' | 'reschedule';
  required?: boolean;
  onTimezoneChange?: (timezone: string) => void;
}) {
  const [zone, setZone] = useState(timezone || DEFAULT_ELECTION_TIMEZONE);
  const editable = mode === 'draft';
  return <div className="space-y-4">
    <div>
      <label className="label" htmlFor="scheduleTimezone">Election timezone</label>
      <input id="scheduleTimezone" name="timezone" className="input max-w-xl" list="election-timezones" value={zone} onChange={(event) => { setZone(event.target.value); onTimezoneChange?.(event.target.value); }} disabled={!editable} required={required} />
      {!editable && <input type="hidden" name="timezone" value={zone} />}
      <datalist id="election-timezones">{zones.map((item) => <option key={item} value={item} />)}</datalist>
      <p className="hint">Enter a valid IANA timezone. Saved schedule times use this zone.</p>
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      {mode !== 'extend' && <DateTimeField name="opensAt" label={mode === 'reschedule' ? 'New opening time' : 'Voting opens'} required={required} defaultValue={opensAt} timezone={zone} />}
      <DateTimeField name="closesAt" label={mode === 'extend' ? 'New closing time' : mode === 'reschedule' ? 'New closing time' : 'Voting closes'} required={required} defaultValue={closesAt} timezone={zone} />
    </div>
  </div>;
}
