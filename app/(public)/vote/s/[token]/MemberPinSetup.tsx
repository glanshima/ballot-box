'use client';

import { useState } from 'react';
import { PinCodeInput } from '@/components/PinCodeInput';
import { LocalTimeWindow } from '@/components/LocalTimeWindow';
import { ErrorMessage } from '@/components/ErrorMessage';

export function MemberPinSetup({ token, beforeOpen, alreadySet = false, onDone, pinPattern = 'numeric', pinLength = 6, votingWindow = '' }: { token: string; beforeOpen: boolean; alreadySet?: boolean; onDone?: () => void; pinPattern?: 'numeric' | 'alphanumeric'; pinLength?: number; votingWindow?: string }) {
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<{ title?: string; nextStep?: string; referenceId?: string }>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [windowStart, windowEnd] = votingWindow.split(' and ');
  const localWindow = windowStart && windowEnd ? <LocalTimeWindow opensAt={windowStart} closesAt={windowEnd} /> : null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pin !== confirm) return setError('The PIN entries do not match.');
    setBusy(true); setError(null); setErrorDetails({});
    try {
      const res = await fetch('/api/vote/claim/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ mode: 'membership', token, pin }) });
      const data = await res.json().catch(() => ({})) as { error?: string; title?: string; nextStep?: string; referenceId?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not save your PIN.');
        setErrorDetails({ title: data.title, nextStep: data.nextStep, referenceId: data.referenceId });
        return;
      }
      setDone(true);
    } catch { setError('We could not confirm whether your PIN was saved.'); setErrorDetails({ nextStep: 'Refresh this page and check your PIN status before submitting again.' }); }
    finally { setBusy(false); }
  }

  if (done) return <section className="card mt-6 space-y-3" role="status"><ol className="grid grid-cols-3 gap-2 text-center text-xs" aria-label="PIN setup progress">{['Verify', 'Set PIN', 'Done'].map((s, i) => <li key={s} className={`rounded-full px-2 py-2 ${i < 2 ? 'bg-stamp-soft text-stamp-ink' : 'bg-stamp text-white'}`}>{i < 2 ? '✓ ' : ''}{s}</li>)}</ol><p className="font-semibold text-green-900">Your PIN is set. Keep it private. {beforeOpen ? <>Come back to this same link when voting opens{localWindow ? <> between {localWindow}</> : ''}.</> : 'Continue with your PIN to enter the ballot.'}</p>{beforeOpen ? <button type="button" className="btn btn-secondary w-full" onClick={() => { setDone(false); setChanging(true); setPin(''); setConfirm(''); }}>Change PIN</button> : <button className="btn btn-primary w-full" onClick={onDone ?? (() => window.location.reload())}>Continue to voting</button>}</section>;
  if (alreadySet && !changing) return <section className="card mt-6 space-y-3" role="status"><ol className="grid grid-cols-3 gap-2 text-center text-xs" aria-label="PIN setup progress">{['Verify', 'Set PIN', 'Done'].map((s, i) => <li key={s} className={`rounded-full px-2 py-2 ${i < 3 ? 'bg-stamp-soft text-stamp-ink' : 'bg-slate-100'}`}>{i < 3 ? '✓ ' : ''}{s}</li>)}</ol><h2 className="text-lg font-bold">PIN setup complete</h2><p className="text-sm text-slate-700">Your PIN is already set. Come back to this same link when voting opens{localWindow ? <> between {localWindow}</> : ''}.</p><button type="button" className="btn btn-secondary w-full" onClick={() => setChanging(true)}>Change PIN</button></section>;
  const rule = `${pinLength} ${pinPattern === 'numeric' ? 'digits' : 'letters or numbers'}`;
  return <form onSubmit={save} className="card mt-6 space-y-3">
    <ol className="grid grid-cols-3 gap-2 text-center text-xs" aria-label="PIN setup progress">{['Verify', 'Set PIN', 'Done'].map((s, i) => <li key={s} className={`rounded-full px-2 py-2 ${i === 0 ? 'bg-stamp-soft text-stamp-ink' : i === 1 ? 'bg-indigo-900 text-white' : 'bg-slate-100 text-slate-600'}`}>{i === 0 ? '✓ ' : ''}{s}</li>)}</ol>
    <h2 className="text-lg font-bold">{beforeOpen ? 'Set up your voting PIN' : 'Set or reset your voting PIN'}</h2>
    <p className="text-sm text-slate-700">Choose a private {rule} PIN. Election administrators cannot view it.</p>
    <fieldset><legend className="label">{rule} PIN</legend><PinCodeInput value={pin} onChange={setPin} length={pinLength} pattern={pinPattern} label="PIN" masked /></fieldset>
    <fieldset><legend className="label">Confirm PIN</legend><PinCodeInput value={confirm} onChange={setConfirm} length={pinLength} pattern={pinPattern} label="Confirm PIN" masked /></fieldset>
    {error && <ErrorMessage message={error} {...errorDetails} />}
    <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving securely…' : 'Save PIN'}</button>
  </form>;
}
