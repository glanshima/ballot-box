'use client';

import { useEffect, useState } from 'react';
import { VoterHeader, type VoterBranding } from '@/components/VoterHeader';

/** Full-screen rotating QR for the venue projector. Polls the authenticated pass endpoint. */
export function VenueScreen({ electionId, title, branding }: { electionId: string; title: string; branding?: VoterBranding }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(0);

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
        setExpiresAt(Date.now() + (j.expiresInSeconds ?? 20) * 1000);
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

  useEffect(() => {
    const timer = setInterval(() => setRemaining(expiresAt ? Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)) : 0), 250);
    return () => clearInterval(timer);
  }, [expiresAt]);

  return (
    <div className="fixed inset-0 z-[100] flex min-h-dvh flex-col items-center justify-center gap-4 overflow-y-auto bg-indigo-950 px-4 py-8 text-center text-white">
      <VoterHeader {...branding} title={title} className="mb-0 w-full max-w-3xl rounded-2xl bg-white px-5 py-4" />
      <h2 className="text-2xl font-bold text-white sm:text-4xl">Scan to confirm you are at the venue</h2>
      {svg ? <div className="w-[min(70vw,55vh)] max-w-[28rem] rounded-2xl bg-white p-3 shadow-float [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} /> : <p aria-live="polite">{err ?? 'Loading venue code…'}</p>}
      <p className="text-sm text-indigo-100">This code changes automatically. Refresh in {remaining}s.</p>
      {err && svg && <p role="alert" className="text-sm text-red-200">Connection problem. The current code may expire before a replacement loads.</p>}
    </div>
  );
}
