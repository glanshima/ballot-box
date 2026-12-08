'use client';

import { useState } from 'react';
import { VoterHeader, type VoterBranding } from '@/components/VoterHeader';
import { OptionAvatar } from '@/components/OptionAvatar';
import { ElectionVotingWindow } from '@/components/ElectionVotingWindow';
import { ErrorMessage } from '@/components/ErrorMessage';

type Option = { id: string; label: string; imageUrl: string | null };
export function RunoffBallot({ token, title, position, options, seats, instructions, branding, opensAt, closesAt }: {
  token: string; title: string; position: string; options: Option[]; seats: number; instructions: string | null; branding: VoterBranding; opensAt: string; closesAt: string;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [abstain, setAbstain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [errorTitle, setErrorTitle] = useState<string | undefined>();
  const [errorNextStep, setErrorNextStep] = useState<string | undefined>();
  const [errorReference, setErrorReference] = useState<string | undefined>();
  const [canCheckStatus, setCanCheckStatus] = useState(false);
  function clearError() { setError(''); setErrorTitle(undefined); setErrorNextStep(undefined); setErrorReference(undefined); setCanCheckStatus(false); }
  async function resolveStatus() {
    try {
      const response = await fetch('/api/vote/runoff/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ token }) });
      const data = await response.json().catch(() => ({})) as { status?: string; safeToRetry?: boolean; title?: string; error?: string; nextStep?: string; referenceId?: string };
      if (data.status === 'recorded') { clearError(); setDone(true); return true; }
      if (data.status === 'not_recorded' && data.safeToRetry) {
        setErrorTitle('No runoff vote was recorded'); setError('Your runoff ballot is not recorded.');
        setErrorNextStep('It is safe to return to your selection and try again.'); setCanCheckStatus(false); return false;
      }
      if (data.status === 'unavailable') {
        setErrorTitle(data.title ?? 'Submission status unavailable'); setError(data.error ?? 'We could not confirm whether your runoff vote was recorded.');
        setErrorNextStep(data.nextStep ?? 'Do not submit again yet. Refresh this page or contact your election officer.'); setCanCheckStatus(true); return false;
      }
      setErrorTitle('We could not confirm your runoff vote'); setError('The submission status check did not complete.');
      setErrorNextStep('Do not submit again yet. Check the status again or contact your election officer.');
      setErrorReference(data.referenceId); setCanCheckStatus(true); return false;
    } catch {
      setErrorTitle('We could not confirm your runoff vote'); setError('The submission status could not be reached.');
      setErrorNextStep('Do not submit again yet. Check the status again or contact your election officer.'); setCanCheckStatus(true); return false;
    }
  }
  async function checkStatus() { setBusy(true); await resolveStatus(); setBusy(false); }
  async function cast() {
    setBusy(true); clearError();
    try {
      const response = await fetch('/api/vote/runoff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ token, optionIds: selected, abstain }) });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string; errorCode?: string; title?: string; nextStep?: string; referenceId?: string };
        if (data.errorCode === 'RUN_ALREADY_RECORDED' || data.errorCode === 'RUN_SUBMISSION_UNCERTAIN' || response.status >= 500) { await resolveStatus(); return; }
        setErrorTitle(data.title); setError(data.error ?? 'We could not record your runoff vote.'); setErrorNextStep(data.nextStep); setErrorReference(data.referenceId); return;
      }
      setDone(true);
    } catch { await resolveStatus(); }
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
      {error && <ErrorMessage message={error} title={errorTitle} nextStep={errorNextStep} referenceId={errorReference}>
        {canCheckStatus && <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={checkStatus} disabled={busy}>Check submission status</button>}
      </ErrorMessage>}
      <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Your runoff vote is final after casting. Your selection will remain secret.</div>
      <button type="button" onClick={cast} disabled={busy || (!selected.length && !abstain) || selected.length > seats} className="btn btn-primary w-full">{busy ? 'Casting…' : 'Cast runoff vote'}</button>
    </section>}
  </main>;
}
