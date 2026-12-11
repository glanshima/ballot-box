'use client';

import { useState } from 'react';
import { CopyButton } from './CopyButton';
import { ShareLinkButton } from './ShareLinkButton';
import { qrSvg } from '@/lib/qr-client';

type Item = { category: string; title: string; url: string; message: string };
export function ElectionSharePanel({ electionId, canManageCategories = false }: { electionId: string; canManageCategories?: boolean }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  const [qr, setQr] = useState<{ category: string; svg: string } | null>(null);
  function audit(category: string, event: 'copy' | 'share' | 'qr') {
    void fetch(`/api/admin/elections/${electionId}/share-links`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category, event }) });
  }
  async function load() {
    setError('');
    try {
      const r = await fetch(`/api/admin/elections/${electionId}/share-links`, { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? 'Sharing links could not be loaded.');
      setItems(data.items);
    } catch (e) { setError(e instanceof Error ? e.message : 'Sharing links could not be loaded.'); }
  }
  return <section className="card space-y-3" aria-labelledby="sharing-heading">
    <h2 id="sharing-heading" className="font-bold">Share election information</h2>
    <p className="text-sm text-slate-700">Only categories enabled by the super admin are available. Personal voter invitations are managed separately.</p>
    {!items && <button type="button" className="btn btn-secondary" onClick={() => void load()}>Open sharing options</button>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {items && !items.length && (
      canManageCategories ? (
        <p className="text-sm text-slate-600">
          No public sharing links are available. Enable a category in{' '}
          <a className="font-semibold text-indigo-700 underline underline-offset-2" href="#public-sharing-categories">Public sharing categories</a>.
        </p>
      ) : (
        <p className="text-sm text-slate-600">No public sharing links are available. Ask a Super Admin to enable a sharing category.</p>
      )
    )}
    {items && <ul className="space-y-3">{items.map((item) => <li key={item.category} className="rounded-lg border p-3">
      <h3 className="font-semibold">{item.title}</h3><div className="mt-2 flex flex-wrap gap-2">
        <CopyButton value={item.url} label="Copy link" onCopy={() => audit(item.category, 'copy')} />
        <ShareLinkButton url={item.url} title={item.title} message={item.message} onShare={() => audit(item.category, 'share')} />
        <a className="btn btn-secondary btn-sm" target="_blank" rel="noreferrer" onClick={() => audit(item.category, 'share')} href={`https://wa.me/?text=${encodeURIComponent(`${item.message}\n${item.url}`)}`} aria-label={`Prepare ${item.title} in WhatsApp`}>WhatsApp</a>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { audit(item.category, 'qr'); setQr({ category: item.category, svg: qrSvg(item.url, 240) }); }}>Show QR code</button>
      </div>{qr?.category === item.category && <div className="mt-3" aria-label={`${item.title} QR code`} dangerouslySetInnerHTML={{ __html: qr.svg }} />}
    </li>)}</ul>}
  </section>;
}
