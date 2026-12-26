'use client';

import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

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
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      </button>
      {copied && <span role="status" className="text-xs text-emerald-700">Copied</span>}
    </span>
  );
}
