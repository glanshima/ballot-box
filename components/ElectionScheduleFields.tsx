'use client';

import { useState } from 'react';
import { DateTimeField } from '@/components/DateTimeField';
import { ElectionTimezoneField } from '@/components/ElectionTimezoneField';
import { DEFAULT_ELECTION_TIMEZONE } from '@/lib/timezone';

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
    <ElectionTimezoneField
      id="schedule-timezone"
      value={zone}
      onChange={(value) => { setZone(value); onTimezoneChange?.(value); }}
      disabled={!editable}
      required={required}
      className="max-w-xl"
    />
    {!editable && <input type="hidden" name="timezone" value={zone} />}
    <div className="grid gap-4 sm:grid-cols-2">
      {mode !== 'extend' && <DateTimeField name="opensAt" label={mode === 'reschedule' ? 'New opening time' : 'Voting opens'} required={required} defaultValue={opensAt} timezone={zone} />}
      <DateTimeField name="closesAt" label={mode === 'extend' ? 'New closing time' : mode === 'reschedule' ? 'New closing time' : 'Voting closes'} required={required} defaultValue={closesAt} timezone={zone} />
    </div>
  </div>;
}
