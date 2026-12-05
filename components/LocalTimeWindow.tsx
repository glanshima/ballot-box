'use client';

import { useEffect, useState } from 'react';

/** Displays an election's saved ISO window using the viewer's own time zone. */
export function LocalTimeWindow({ opensAt, closesAt }: { opensAt: string; closesAt: string }) {
  const [text, setText] = useState(`${opensAt.slice(0, 16).replace('T', ' ')} UTC and ${closesAt.slice(0, 16).replace('T', ' ')} UTC`);
  useEffect(() => {
    const fmt = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    setText(`${fmt(opensAt)} and ${fmt(closesAt)}`);
  }, [opensAt, closesAt]);
  return <time dateTime={`${opensAt}/${closesAt}`} suppressHydrationWarning>{text}</time>;
}
