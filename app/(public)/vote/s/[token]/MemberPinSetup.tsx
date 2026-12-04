'use client';

import { useState } from 'react';

export function MemberPinSetup({ token, beforeOpen, alreadySet = false, onDone }: { token: string; beforeOpen: boolean; alreadySet?: boolean; onDone?: () => void }) {
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pin !== confirm) return setError('The PIN entries do not match.');
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/vote/claim/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ mode: 'membership', token, pin }) });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) return setError(data.error ?? 'Could not save your PIN. Please try again.');
      setDone(true);
    } catch { setError('Network problem. Please try again.'); }
    finally { setBusy(false); }
  }

  if (done) return <section className="card mt-6 space-y-3" role="status"><p className="font-semibold text-green-900">Your PIN is set. Keep it private. {beforeOpen ? 'Use this same link and PIN when voting opens.' : 'Continue with your PIN to enter the ballot.'}</p>{beforeOpen ? <button type="button" className="btn btn-secondary" onClick={() => { setDone(false); setChanging(true); setPin(''); setConfirm(''); }}>Change PIN</button> : <button className="btn btn-primary" onClick={onDone ?? (() => window.location.reload())}>Continue to voting</button>}</section>;
  if (alreadySet && !changing) return <section className="card mt-6 space-y-3" role="status"><h2 className="text-lg font-bold">PIN setup complete</h2><p className="text-sm text-slate-700">Your PIN is already set. There is nothing else to do now. Come back to this same link when voting opens.</p><button type="button" className="btn btn-secondary" onClick={() => setChanging(true)}>Change PIN</button></section>;
  return <form onSubmit={save} className="card mt-6 space-y-3">
    <h2 className="text-lg font-bold">{beforeOpen ? 'Set up your voting PIN' : 'Set or reset your voting PIN'}</h2>
    <p className="text-sm text-slate-700">Choose a private six-digit PIN. Election administrators cannot view it.</p>
    <label className="block"><span className="label">Six-digit PIN</span><input className="input tracking-widest" inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={6} pattern="[0-9]{6}" required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}/></label>
    <label className="block"><span className="label">Confirm PIN</span><input className="input tracking-widest" inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={6} pattern="[0-9]{6}" required value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))}/></label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving securely…' : 'Save PIN'}</button>
  </form>;
}
