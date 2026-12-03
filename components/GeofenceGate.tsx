'use client';

import { useState } from 'react';

/**
 * Second layer for venue-only elections. Explains WHY location is needed before the browser prompt.
 * Coordinates are sent once for a pass/fail check and are never stored or logged by the server.
 */
export function GeofenceGate({ electionId, venueName }: { electionId: string; venueName: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function check() {
    setBusy(true);
    setError(null);
    if (!navigator.geolocation) {
      setBusy(false);
      setError('This browser cannot share its location. Ask your election officer for help.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const res = await fetch('/api/vote/presence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ electionId, lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
        }).catch(() => null);
        if (res?.ok) return window.location.reload();
        const j = (await res?.json().catch(() => null)) as { error?: string } | null;
        setError(j?.error ?? 'Could not confirm your location. Please try again.');
        setBusy(false);
      },
      () => {
        setBusy(false);
        setError('Location access was denied. Allow it in your browser settings and try again, or ask your election officer for help.');
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  }

  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <div className="card text-center">
        <h1 className="text-xl font-bold">Confirm you are at the venue</h1>
        <p className="mt-2 text-slate-700">
          This election is voting in person{venueName ? ` at ${venueName}` : ''}. We check your location once to confirm you are there. It is not stored or recorded.
        </p>
        {error && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{error}</p>}
        <button type="button" onClick={check} disabled={busy} className="btn btn-primary mt-5 w-full">
          {busy ? 'Checking…' : 'Share my location'}
        </button>
      </div>
    </main>
  );
}
