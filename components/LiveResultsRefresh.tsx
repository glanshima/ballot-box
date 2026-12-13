'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MONITORING_REFRESH_MS } from '@/lib/monitoring-config';

export function LiveResultsRefresh({ label = 'Live results refresh in', intervalSeconds = MONITORING_REFRESH_MS.statusAndParticipation / 1000 }: { label?: string; intervalSeconds?: number }) {
  const router = useRouter();
  const [secondsLeft, setSecondsLeft] = useState(intervalSeconds);

  useEffect(() => {
    let remaining = intervalSeconds;
    setSecondsLeft(remaining);
    const timer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        router.refresh();
        remaining = intervalSeconds;
      }
      setSecondsLeft(remaining);
    }, 1000);
    return () => clearInterval(timer);
  }, [intervalSeconds, router]);

  return <p className="text-xs text-slate-600" aria-live="off">{label} <span className="font-mono font-semibold tabular-nums">{secondsLeft}s</span></p>;
}
