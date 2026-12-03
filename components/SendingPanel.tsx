'use client';

import { useEffect, useState } from 'react';

type Summary = { sent: number; failed: number; retried: number; fellBack: number; quotaHit: string[] };

/**
 * Keeps draining the outbox while this panel is open (Hobby-safe: no frequent cron needed).
 * Stops when nothing is queued. Daily-limit hits are shown, not retried in a loop.
 */
export function SendingPanel({ electionId, queued }: { electionId: string; queued: number }) {
  const [last, setLast] = useState<Summary | null>(null);
  const [remaining, setRemaining] = useState(queued);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || remaining <= 0) return;
    let stop = false;
    async function tick() {
      const res = await fetch('/api/admin/outbox/drain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ electionId }) }).catch(() => null);
      if (!res?.ok || stop) return;
      const s = (await res.json()) as Summary;
      setLast(s);
      setRemaining((r) => Math.max(0, r - s.sent));
      if (s.quotaHit.length) setPaused(true); // daily limit: resumes tomorrow
    }
    const t = setInterval(tick, 60_000);
    void tick();
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [electionId, paused, remaining]);

  if (queued <= 0 && !last) return null;
  return (
    <div role="status" className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950">
      {remaining > 0 && !paused ? `Sending… about ${remaining} left. Keep this page open; a batch goes out every minute.` : paused ? 'Paused: the daily sending limit was reached. Sending resumes tomorrow (or raise the budget).' : 'All queued messages have been processed.'}
      {last && <span className="ml-2 text-indigo-900">Last batch: {last.sent} sent, {last.retried} retrying, {last.fellBack} fell back, {last.failed} failed.</span>}
    </div>
  );
}
