'use client';

import { useEffect, useState } from 'react';

type ElectionPhase = 'draft' | 'open' | 'closed' | 'published' | 'scheduled';

function durationParts(totalSeconds: number) {
  const seconds = Math.max(0, totalSeconds);
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const rest = seconds % 60;
  return { days, hours, minutes, seconds: rest };
}

export function ElectionCountdown({ opensAt, closesAt, status, className = '' }: {
  opensAt: string;
  closesAt: string;
  status: ElectionPhase;
  className?: string;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  if (now === null) return <p className={`text-sm text-slate-600 ${className}`}>Countdown loading…</p>;
  const opens = new Date(opensAt).getTime();
  const closes = new Date(closesAt).getTime();
  if (status === 'closed' || status === 'published' || now >= closes) {
    return <p className={`text-sm font-semibold text-slate-700 ${className}`}>Voting has ended.</p>;
  }
  if (status === 'draft' && now >= opens) {
    return <p className={`text-sm font-semibold text-amber-900 ${className}`}>The scheduled opening time has passed. Voting begins when the election is launched.</p>;
  }

  const opening = now < opens;
  const remaining = durationParts(Math.ceil(((opening ? opens : closes) - now) / 1000));
  const value = `${remaining.days} days, ${String(remaining.hours).padStart(2, '0')} hours, ${String(remaining.minutes).padStart(2, '0')} minutes, ${String(remaining.seconds).padStart(2, '0')} seconds`;
  return (
    <p className={`text-sm text-slate-700 ${className}`} role="timer" aria-label={`${opening ? 'Voting opens' : 'Voting closes'} in ${value}`}>
      <span className="font-semibold">{opening ? 'Voting opens in ' : 'Voting closes in '}</span>
      <span className="font-mono font-semibold tabular-nums text-indigo-800">{remaining.days}:{String(remaining.hours).padStart(2, '0')}:{String(remaining.minutes).padStart(2, '0')}:{String(remaining.seconds).padStart(2, '0')}</span>
      <span className="ml-1 text-xs text-slate-500">days : hrs : mins : secs</span>
    </p>
  );
}
