'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

const REFRESH_SECONDS = 30;

export function LiveResultsRefresh({ label = 'Live results refresh in' }: { label?: string }) {
  const router = useRouter();
  const [secondsLeft, setSecondsLeft] = useState(REFRESH_SECONDS);

  useEffect(() => {
    let remaining = REFRESH_SECONDS;
    const timer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        router.refresh();
        remaining = REFRESH_SECONDS;
      }
      setSecondsLeft(remaining);
    }, 1000);
    return () => clearInterval(timer);
  }, [router]);

  return <p className="text-xs text-slate-600" aria-live="off">{label} <span className="font-mono font-semibold tabular-nums">{secondsLeft}s</span></p>;
}
