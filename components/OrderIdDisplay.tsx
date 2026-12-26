'use client';

import { useState } from 'react';

export function OrderIdDisplay({ value }: { value: string }) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const short = value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;

  async function copyFullId(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 font-mono text-xs">
      <button
        type="button"
        className="rounded underline decoration-dotted underline-offset-2 hover:text-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        aria-expanded={revealed}
        aria-label={revealed ? 'Hide full order ID' : 'Reveal full order ID'}
        title={revealed ? 'Hide full order ID' : 'Reveal full order ID'}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); setRevealed((current) => !current); }}
      >
        {revealed ? value : short}
      </button>
      <button
        type="button"
        onClick={copyFullId}
        className="inline-flex min-h-7 min-w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        aria-label={copied ? 'Order ID copied' : 'Copy full order ID'}
        title={copied ? 'Copied full order ID' : 'Copy full order ID'}
      >
        {copied ? <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg> : <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></svg>}
      </button>
      {copied && <span role="status" className="text-xs text-emerald-700">Copied</span>}
    </span>
  );
}
