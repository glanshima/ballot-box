'use client';

import { useEffect, useState } from 'react';

/** Full-screen rotating QR for the venue projector. Polls the authenticated pass endpoint. */
export function VenueScreen({ electionId, title }: { electionId: string; title: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stop = false;
    async function load() {
      try {
        const res = await fetch(`/api/admin/elections/${electionId}/venue-pass`, { cache: 'no-store' });
        const j = (await res.json()) as { url?: string; expiresInSeconds?: number; error?: string };
        if (!res.ok || !j.url) throw new Error(j.error ?? 'Unavailable');
        const { qrSvg } = await import('@/lib/qr-client');
        if (stop) return;
        setSvg(qrSvg(j.url, 360));
        setErr(null);
        timer = setTimeout(load, Math.max(3, (j.expiresInSeconds ?? 20) - 3) * 1000); // refresh before it rotates
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Unavailable');
        timer = setTimeout(load, 5000);
      }
    }
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [electionId]);

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 text-center">
      <h2 className="text-2xl font-bold text-slate-900">{title}</h2>
      <p className="text-lg text-slate-700">Scan to confirm you are at the venue</p>
      {svg ? <div className="rounded-xl bg-white p-3 shadow" dangerouslySetInnerHTML={{ __html: svg }} /> : <p>{err ?? 'Loading…'}</p>}
      <p className="text-sm text-slate-600">This code changes every few seconds.</p>
      {err && svg && <p role="alert" className="text-sm text-red-700">Connection problem: {err}</p>}
    </div>
  );
}
