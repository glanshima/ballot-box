'use client';

import { useState } from 'react';
import { VoterHeader, type VoterBranding } from '@/components/VoterHeader';
import { OptionAvatar } from '@/components/OptionAvatar';
import { ElectionVotingWindow } from '@/components/ElectionVotingWindow';

type Option = { id: string; label: string; imageUrl: string | null };
export function RunoffBallot({ token, title, position, options, seats, instructions, branding, opensAt, closesAt }: {
  token: string; title: string; position: string; options: Option[]; seats: number; instructions: string | null; branding: VoterBranding; opensAt: string; closesAt: string;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [abstain, setAbstain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  async function cast() {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/vote/runoff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ token, optionIds: selected, abstain }) });
      if (!response.ok) { const data = await response.json() as { error?: string }; setError(data.error ?? 'We could not record your vote.'); return; }
      setDone(true);
    } catch { setError('Network problem. Your vote was not recorded. Try again.'); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-2xl px-4 py-8">
    <VoterHeader title={title} {...branding} />
    <ElectionVotingWindow opensAt={opensAt} closesAt={closesAt} status="open" label="Runoff voting window" />
    <p className="mb-2 text-sm font-semibold uppercase tracking-wide text-indigo-800">Runoff vote</p>
    <h1 className="text-2xl font-bold text-indigo-950">{position}</h1>
    <p className="mt-2 text-sm text-slate-700">This ballot covers only the tied position. {seats > 1 ? `Select up to ${seats} candidate(s), or abstain.` : 'Select one candidate, or abstain.'}</p>
    {instructions && <p className="mt-3 rounded-lg bg-indigo-50 p-3 text-sm text-indigo-950">{instructions}</p>}
    {done ? <section className="card mt-6 text-center" role="status"><h2 className="text-xl font-bold">Runoff vote recorded</h2><p className="mt-2 text-sm text-slate-700">Your choices are not shown on this confirmation.</p><p className="mt-3 text-xs text-slate-600">Voting closes {new Date(closesAt).toLocaleString()}</p></section> : <section className="card mt-6 space-y-3">
      {options.map((option) => <label key={option.id} className="flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border p-3 hover:border-indigo-500">
        <input type={seats > 1 ? 'checkbox' : 'radio'} name="runoff-choice" checked={selected.includes(option.id)} onChange={() => { setAbstain(false); setSelected((current) => { if (current.includes(option.id)) return current.filter((id) => id !== option.id); if (seats === 1) return [option.id]; return current.length < seats ? [...current, option.id] : current; }); }} className="h-5 w-5 accent-indigo-700" />
        {option.imageUrl && <OptionAvatar label={option.label} imageUrl={option.imageUrl} size="sm" />}
        <span className="font-semibold">{option.label}</span>
      </label>)}
      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-dashed p-3"><input type="radio" name="runoff-choice" checked={abstain} onChange={() => { setSelected([]); setAbstain(true); }} className="h-5 w-5 accent-indigo-700" />Abstain</label>
      {!selected.length && !abstain && <p className="text-sm text-slate-600">Select a candidate or explicitly choose abstain before casting.</p>}
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Your runoff vote is final after casting. Your selection will remain secret.</div>
      <button type="button" onClick={cast} disabled={busy || (!selected.length && !abstain) || selected.length > seats} className="btn btn-primary w-full">{busy ? 'Casting…' : 'Cast runoff vote'}</button>
    </section>}
  </main>;
}
