'use client';

import { useMemo } from 'react';
import { formatTimezoneOption, getAllTimezoneOptions } from '@/lib/timezone';

const TIMEZONE_OPTIONS = getAllTimezoneOptions();

export function ElectionTimezoneField({
  id = 'election-timezone',
  value,
  onChange,
  disabled = false,
  required = true,
  className = '',
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
}) {
  const options = useMemo(() => TIMEZONE_OPTIONS.some((option) => option.value === value)
    ? TIMEZONE_OPTIONS
    : [...TIMEZONE_OPTIONS, formatTimezoneOption(value)].sort((a, b) => a.value.localeCompare(b.value)), [value]);
  const common = options.filter((option) => option.value === 'Africa/Lagos' || option.value === 'UTC');
  const others = options.filter((option) => option.value !== 'Africa/Lagos' && option.value !== 'UTC');

  return (
    <div>
      <label htmlFor={id} className="label">Election timezone</label>
      <select
        id={id}
        name="timezone"
        className={`input h-[38px] rounded-lg border-slate-300 px-3 py-0 pr-9 text-[13.5px] text-slate-900 focus:border-blue-600 focus:ring-[3px] focus:ring-[rgba(37,99,235,0.12)] ${className}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        required={required}
      >
        <optgroup label="Common / Default">
          {common.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </optgroup>
        <optgroup label="All time zones">
          {others.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </optgroup>
      </select>
      <p className="hint text-xs">All voting start and end times will be enforced in this timezone.</p>
    </div>
  );
}
