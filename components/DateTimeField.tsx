'use client';

import { useEffect, useId, useState } from 'react';
import { dateTimeInputValue } from '@/lib/timezone';

const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/**
 * datetime-local shows/accepts the BROWSER's local time; a hidden field submits
 * an unambiguous ISO-8601 instant so the server never guesses a time zone.
 */
export function DateTimeField({ name, label, defaultValue, required, disabled, timezone }: {
  name: string;
  label: string;
  defaultValue?: string | null;
  required?: boolean;
  disabled?: boolean;
  timezone?: string;
}) {
  const id = useId();
  const [local, setLocal] = useState('');
  useEffect(() => {
    if (!defaultValue) { setLocal(''); return; }
    const date = new Date(defaultValue);
    try { setLocal(timezone ? dateTimeInputValue(date, timezone) : toLocalInput(date)); }
    catch { setLocal(''); }
  }, [defaultValue, timezone]);
  const submittedValue = local ? (timezone ? local : new Date(local).toISOString()) : '';
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input id={id} type="datetime-local" className="input" value={local} required={required} disabled={disabled} onChange={(e) => setLocal(e.target.value)} />
      <input type="hidden" name={name} value={submittedValue} />
      <p className="hint">{timezone ? `Election time (${timezone})` : `Your local time (${typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : ''})`}</p>
    </div>
  );
}
