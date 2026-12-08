'use client';

import { useEffect } from 'react';

export default function GlobalErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (error.digest) console.error(JSON.stringify({ event: 'app.root_render_error', referenceId: error.digest }));
  }, [error]);

  return <html lang="en"><body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f8fafc', color: '#0f172a', fontFamily: 'system-ui, sans-serif' }}>
    <main style={{ width: 'min(42rem, calc(100% - 2rem))', padding: '2rem', border: '1px solid #cbd5e1', borderRadius: '1rem', background: '#fff' }}>
      <h1 style={{ marginTop: 0 }}>We could not load BallotBox</h1>
      <p>An unexpected problem stopped the page from loading. No private election or ballot details are shown here.</p>
      <p>Try loading the page again. If the problem continues, contact the administrator{error.digest ? ` with reference ${error.digest}` : ''}.</p>
      <button type="button" onClick={reset} style={{ minHeight: '2.75rem', padding: '0 1rem', border: 0, borderRadius: '.5rem', color: '#fff', background: '#4338ca', fontWeight: 600 }}>Try again</button>
    </main>
  </body></html>;
}
