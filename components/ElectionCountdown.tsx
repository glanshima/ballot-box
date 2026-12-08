'use client';

import { useEffect, useState } from 'react';
import { MONITORING_REFRESH_MS, CLOSING_SOON_MINUTES } from '@/lib/monitoring-config';

type ElectionPhase = 'draft' | 'open' | 'closed' | 'published' | 'scheduled';

function durationParts(totalSeconds: number) {
  const seconds = Math.max(0, totalSeconds);
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const rest = seconds % 60;
  return { days, hours, minutes, seconds: rest };
}

export function ElectionCountdown({ opensAt, closesAt, status, className = '', serverNow, timezone }: {
  opensAt: string;
  closesAt: string;
  status: ElectionPhase;
  className?: string;
  serverNow?: string;
  timezone?: string;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const serverBase = serverNow ? new Date(serverNow).getTime() : Date.now();
    const monotonicBase = performance.now();
    const update = () => setNow(serverBase + (performance.now() - monotonicBase));
    update();
    const timer = setInterval(update, MONITORING_REFRESH_MS.countdown);
    return () => clearInterval(timer);
  }, [serverNow]);

  if (now === null) return <p className={`text-sm text-slate-600 ${className}`}>Countdown loading…</p>;
  const opens = new Date(opensAt).getTime();
  const closes = new Date(closesAt).getTime();
  if (status === 'closed' || status === 'published') {
    return <p className={`text-sm font-semibold text-slate-700 ${className}`}>Voting has ended.</p>;
  }
  if (status === 'draft') {
    return <p className={`text-sm font-semibold text-slate-700 ${className}`}>{now >= opens ? 'Scheduled opening time passed. Voting begins after an administrator launches the election.' : 'Draft · launch this election before the scheduled voting window can begin.'}</p>;
  }
  if (now >= closes) {
    return <p className={`text-sm font-semibold text-amber-900 ${className}`}>Past scheduled end — awaiting server status update.</p>;
  }

  const opening = now < opens;
  const remaining = durationParts(Math.ceil(((opening ? opens : closes) - now) / 1000));
  const value = `${remaining.days} days, ${String(remaining.hours).padStart(2, '0')} hours, ${String(remaining.minutes).padStart(2, '0')} minutes, ${String(remaining.seconds).padStart(2, '0')} seconds`;
  const remainingSeconds = Math.ceil(((opening ? opens : closes) - now) / 1000);
  const closingSoon = !opening && remainingSeconds <= CLOSING_SOON_MINUTES * 60;
  return (
    <div className={className}>
      {closingSoon && <p className="mb-1 text-sm font-semibold text-amber-900">Voting is closing soon.</p>}
      <p className="text-sm text-slate-700" role="timer" aria-label={`${opening ? 'Voting opens' : 'Voting closes'} in ${value}${timezone ? ` ${timezone}` : ''}`}>
        <span className="font-semibold">{opening ? 'Voting opens in ' : 'Voting closes in '}</span>
        <span className="font-mono font-semibold tabular-nums text-indigo-800">{remaining.days}:{String(remaining.hours).padStart(2, '0')}:{String(remaining.minutes).padStart(2, '0')}:{String(remaining.seconds).padStart(2, '0')}</span>
        <span className="ml-1 text-xs text-slate-500">days : hrs : mins : secs{timezone ? ` · ${timezone}` : ''}</span>
      </p>
    </div>
  );
}
