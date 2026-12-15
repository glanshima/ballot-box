'use client';

import { useEffect, useRef, useState } from 'react';
import { OptionAvatar } from '@/components/OptionAvatar';
import { VoterHeader, type VoterBranding } from '@/components/VoterHeader';
import { HelpTip } from '@/components/HelpTip';
import { ElectionVotingWindow } from '@/components/ElectionVotingWindow';
import { ErrorMessage } from '@/components/ErrorMessage';
import { BallotBoxBrand } from '@/components/BallotBoxBrand';

type Opt = { id: string; label: string; description: string | null; imageUrl: string | null };
type Group = { position: string | null; options: Opt[]; seats?: number };
const ABSTAIN = 'abstain';
const ERRORS: Record<string, string> = {
  voted: 'This voting link has already been used.', expired: 'This voting link has expired.', closed: 'Voting has closed.',
  not_open: 'Voting has not opened yet.', invalid: 'This voting link is not valid.', session: 'Your session has ended. Please verify again.',
  presence_required: 'Scan the code on the venue screen to continue.', invalid_choice: 'Your selection could not be accepted. Review it and try again.',
};

export function BallotForm({ token, claim = false, title, description, groups, branding, opensAt, closesAt }: {
  /** Personal one-time token. Omit for the shared-link path (claim session cookie authenticates instead). */
  token?: string; claim?: boolean; title: string; description: string | null; groups: Group[];
  branding?: VoterBranding; opensAt?: string; closesAt?: string;
}) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [positionIndex, setPositionIndex] = useState(0);
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [errorTitle, setErrorTitle] = useState<string | undefined>();
  const [errorNextStep, setErrorNextStep] = useState<string | undefined>();
  const [errorReference, setErrorReference] = useState<string | undefined>();
  const [canCheckSubmission, setCanCheckSubmission] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [recordedAt, setRecordedAt] = useState('');
  const [manifestoModal, setManifestoModal] = useState<{ position: string | null; option: Opt } | null>(null);
  const manifestoCloseRef = useRef<HTMLButtonElement>(null);
  const manifestoOpenerRef = useRef<HTMLElement | null>(null);
  const keyOf = (g: Group) => g.position ?? '';
  const selectedCount = groups.filter((g) => (picked[keyOf(g)]?.length ?? 0) > 0).length;
  const complete = groups.length > 0 && selectedCount === groups.length;
  const currentGroup = groups[positionIndex];

  useEffect(() => {
    setOffline(!navigator.onLine);
    const online = () => setOffline(false), offlineEvent = () => setOffline(true);
    window.addEventListener('online', online); window.addEventListener('offline', offlineEvent);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offlineEvent); };
  }, []);
  useEffect(() => {
    if (!manifestoModal) return;
    manifestoOpenerRef.current = document.activeElement as HTMLElement | null;
    manifestoCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setManifestoModal(null); return; }
      if (e.key !== 'Tab') return;
      const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="manifesto-modal-title"]');
      const items = dialog ? Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')) : [];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = previousOverflow; manifestoOpenerRef.current?.focus(); manifestoOpenerRef.current = null; };
  }, [manifestoModal]);

  function goToStep(next: 0 | 1 | 2) {
    setStep(next);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  }
  function changePosition(index: number) {
    setPositionIndex(index); goToStep(0);
  }
  function clearError() {
    setError(null); setErrorTitle(undefined); setErrorNextStep(undefined); setErrorReference(undefined); setCanCheckSubmission(false);
  }
  async function resolveSubmissionStatus() {
    try {
      const response = await fetch(claim ? '/api/vote/claim/status' : '/api/vote/status', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify(claim ? {} : { token }),
      });
      const data = await response.json().catch(() => ({})) as { status?: string; safeToRetry?: boolean; error?: string; title?: string; nextStep?: string; referenceId?: string };
      if (data.status === 'recorded') {
        clearError(); setRecordedAt(''); goToStep(2); return true;
      }
      if (data.status === 'not_recorded' && data.safeToRetry) {
        setErrorTitle('No vote was recorded'); setError('Your ballot is not recorded.');
        setErrorNextStep('It is safe to return to your choices and try again.'); setCanCheckSubmission(false); return false;
      }
      if (data.status === 'unavailable') {
        setErrorTitle(data.title ?? 'Submission status unavailable');
        setError(data.error ?? 'We could not confirm whether your ballot was recorded.');
        setErrorNextStep(data.nextStep ?? 'Do not submit again yet. Refresh this page or contact your election officer for help.');
        setCanCheckSubmission(true); return false;
      }
      setErrorTitle('We could not confirm your vote');
      setError('The submission status check did not complete.');
      setErrorNextStep('Do not submit again yet. Check the status again or contact your election officer.');
      setErrorReference(data.referenceId); setCanCheckSubmission(true); return false;
    } catch {
      setErrorTitle('We could not confirm your vote');
      setError('The submission status could not be reached.');
      setErrorNextStep('Do not submit again yet. Check the status again or contact your election officer.');
      setCanCheckSubmission(true); return false;
    }
  }
  async function checkSubmissionStatus() {
    setBusy(true);
    await resolveSubmissionStatus();
    setBusy(false);
  }
  async function submit() {
    setBusy(true); clearError();
    try {
      const res = await fetch(claim ? '/api/vote/claim' : '/api/vote', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ ...(claim ? {} : { token }), choices: groups.flatMap<{ position: string | null; optionId: string | null }>((g) => { const choices = picked[keyOf(g)] ?? []; return choices.length === 1 && choices[0] === ABSTAIN ? [{ position: g.position, optionId: null }] : choices.map((optionId) => ({ position: g.position, optionId })); }) }),
      });
      if (res.ok) {
        setRecordedAt(new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }));
        goToStep(2); return;
      }
      if (res.status === 429) setError('Too many tries. Wait a few minutes, then try again.');
      else {
        const data = (await res.json().catch(() => ({}))) as { code?: string; errorCode?: string; error?: string; title?: string; nextStep?: string; referenceId?: string };
        if (data.code === 'voted' || data.errorCode === 'VOT_ALREADY_RECORDED' || res.status >= 500) {
          await resolveSubmissionStatus();
        } else {
          setErrorTitle(data.title); setError(data.error ?? ERRORS[data.code ?? ''] ?? 'We could not record your vote.');
          setErrorNextStep(data.nextStep); setErrorReference(data.referenceId);
        }
      }
    } catch { await resolveSubmissionStatus(); }
    finally { setBusy(false); }
  }

  return <div className="min-h-dvh bg-slate-50 pb-28 sm:pb-12">
    <main className="mx-auto max-w-2xl px-4 pt-6 sm:pt-8">
      {branding && <VoterHeader title={title} {...branding} />}
      {opensAt && closesAt && <ElectionVotingWindow opensAt={opensAt} closesAt={closesAt} status="open" />}
      <div className="mb-4 flex justify-end"><HelpTip label="How voting works">Choose up to the available number of seats for each position, or abstain. Review your selections before casting; a vote cannot be changed after submission.</HelpTip></div>
      {!branding && <header className="mb-5 flex flex-wrap items-center justify-center gap-2"><BallotBoxBrand variant="inline" /><span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs text-indigo-800">Private ballot</span></header>}
      {step < 2 && <div className="mb-6">
        <h1 className="text-balance text-2xl font-bold tracking-tight text-indigo-950 sm:text-3xl">{title}</h1>
        {description && <p className="mt-2 whitespace-pre-line text-base leading-relaxed text-slate-700">{description}</p>}
      </div>}
      {step < 2 && <ol className="mb-5 flex items-center gap-2 text-sm" aria-label="Ballot progress">
        {(['Select', 'Review', 'Done'] as const).map((label, i) => <li key={label} aria-current={step === i ? 'step' : undefined} className={`flex items-center gap-2 ${step === i ? 'font-semibold text-indigo-900' : i < step ? 'text-stamp-ink' : 'text-slate-500'}`}>
          <span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs ${i < step ? 'bg-stamp text-white' : i === step ? 'bg-indigo-700 text-white' : 'bg-slate-200'}`}>{i < step ? '✓' : i + 1}</span><span className="hidden sm:inline">{label}</span>{i < 2 && <span aria-hidden="true" className="text-slate-300">›</span>}
        </li>)}
      </ol>}

      {offline && step === 0 && <p className="mb-4 rounded-control border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">You&apos;re offline. Your choices stay on this screen; reconnect before casting your vote. Don&apos;t reload this page.</p>}

      {step === 2 ? <section className="slip overflow-hidden" role="status" aria-live="polite">
        <div className="p-6 text-center sm:p-8"><div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-stamp-soft text-stamp-ink"><svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg></div>
          <h2 className="mt-4 text-2xl font-bold text-indigo-950">Vote recorded</h2><p className="mt-2 text-sm text-slate-700">Your vote has been counted. Your choices are not shown on this confirmation.</p>
        </div><div className="slip-tear" aria-hidden="true" /><div className="space-y-1 p-5 text-center text-sm"><p className="font-semibold text-slate-900">{title}</p>{recordedAt && <p className="text-slate-600">Recorded {recordedAt}</p>}{closesAt && <p className="text-slate-600">Voting closes {new Date(closesAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p>}<p className="pt-2 text-slate-600">You can safely close this page.</p></div>
        </section> : step === 0 && currentGroup ? <section className="space-y-4" aria-label="Ballot selection">
          {groups.length > 1 && <nav aria-label="Ballot positions" className="flex flex-wrap gap-2">{groups.map((g, i) => {
            const answered = (picked[keyOf(g)]?.length ?? 0) > 0;
            return <button key={keyOf(g)} type="button" onClick={() => changePosition(i)} aria-current={i === positionIndex ? 'step' : undefined} className={`min-h-11 rounded-full border px-3 text-sm font-semibold ${i === positionIndex ? 'border-indigo-800 bg-indigo-800 text-white' : answered ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-300 bg-white text-slate-700'}`}>
              {g.position ?? `Position ${i + 1}`} <span className="sr-only">{answered ? ', answered' : ', not answered'}</span>{answered ? ' ✓' : ''}
            </button>;
          })}</nav>}
        <div className="flex items-center justify-between gap-4"><div><p className="text-sm font-semibold text-indigo-900">{positionIndex + 1} of {groups.length} positions</p><div className="mt-2 flex gap-1" aria-hidden="true">{groups.map((g, i) => <span key={keyOf(g)} className={`h-1.5 flex-1 rounded-full ${i <= positionIndex ? 'bg-indigo-700' : 'bg-slate-300'}`} />)}</div></div><p className="text-right text-xs text-slate-600">{selectedCount} of {groups.length} chosen</p></div>
        <fieldset className="card">
          <legend className="mb-4 w-full text-xl font-bold text-indigo-950">{currentGroup.position ?? 'Choose one option'}{(currentGroup.seats ?? 1) > 1 && <span className="ml-2 text-sm font-medium text-slate-600">Choose up to {currentGroup.seats}</span>}</legend>
          <div className="space-y-3">{currentGroup.options.map((option) => {
            const selectedForPosition = picked[keyOf(currentGroup)] ?? [];
            const isSelected = selectedForPosition.includes(option.id);
            return <div key={option.id} className={`rounded-surface border-2 transition duration-150 ${isSelected ? 'border-stamp bg-stamp-soft' : 'border-slate-200 bg-white hover:border-slate-400'}`}>
              <label className="flex min-h-[76px] cursor-pointer items-center gap-3 p-3.5 active:scale-[0.995]">
                <input type={(currentGroup.seats ?? 1) > 1 ? 'checkbox' : 'radio'} name={`position-${positionIndex}`} checked={isSelected} onChange={() => setPicked((prev) => { const stored = prev[keyOf(currentGroup)] ?? []; const current = stored.includes(ABSTAIN) ? [] : stored; if ((currentGroup.seats ?? 1) === 1) return { ...prev, [keyOf(currentGroup)]: [option.id] }; const next = current.includes(option.id) ? current.filter((id) => id !== option.id) : current.length < (currentGroup.seats ?? 1) ? [...current, option.id] : current; return { ...prev, [keyOf(currentGroup)]: next }; })} className="h-6 w-6 shrink-0 accent-stamp" />
                <OptionAvatar label={option.label} imageUrl={option.imageUrl} />
                <span className="min-w-0 flex-1"><span className="block break-words text-[17px] font-semibold text-slate-900">{option.label}<span className="sr-only">{isSelected ? ' — Selected' : ''}</span></span>{option.description && <span className="mt-1 line-clamp-2 block text-sm leading-relaxed text-slate-600">{option.description}</span>}</span>
                {isSelected && <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-stamp text-xl font-bold text-white" aria-hidden="true">✓</span>}
              </label>
              {(option.description?.length ?? 0) > 140 && <div className="border-t border-slate-200 px-4 py-2"><button type="button" onClick={() => setManifestoModal({ position: currentGroup.position, option })} className="min-h-10 text-sm font-semibold text-indigo-700 hover:underline">Read full profile</button></div>}
            </div>;
          })}
          <label className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-surface border-2 p-3.5 ${(picked[keyOf(currentGroup)]?.[0] === ABSTAIN) ? 'border-stamp bg-stamp-soft' : 'border-dashed border-slate-300 bg-white'}`}>
            <input type="radio" name={`position-${positionIndex}`} checked={picked[keyOf(currentGroup)]?.[0] === ABSTAIN} onChange={() => setPicked((prev) => ({ ...prev, [keyOf(currentGroup)]: [ABSTAIN] }))} className="h-6 w-6 shrink-0 accent-stamp" />
            <span className="flex-1 font-medium text-slate-800">Abstain (no preference)</span>{picked[keyOf(currentGroup)]?.[0] === ABSTAIN && <span className="flex h-9 w-9 items-center justify-center rounded-full bg-stamp text-lg text-white" aria-hidden="true">✓</span>}
          </label></div>
        </fieldset>
      </section> : step === 1 ? <section className="space-y-4">
        <div className="rounded-surface border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"><strong>Final check:</strong> Once submitted, your vote is final and cannot be changed.</div>
        <ul className="space-y-3">{groups.map((g, i) => { const selection = picked[keyOf(g)] ?? []; const options = g.options.filter((o) => selection.includes(o.id)); return <li key={keyOf(g)} className="slip flex items-center justify-between gap-3 p-4">
          <div className="flex min-w-0 items-center gap-3">{options[0] && <OptionAvatar label={options[0].label} imageUrl={options[0].imageUrl} size="sm" />}<div className="min-w-0"><p className="text-xs font-semibold text-slate-600">{g.position ?? 'Your choice'}</p><p className="break-words font-semibold text-slate-900">{selection.includes(ABSTAIN) ? 'Abstain' : options.map((o) => o.label).join(', ')}</p></div></div>
          <button type="button" onClick={() => changePosition(i)} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-indigo-700 hover:underline">Change</button>
        </li>; })}</ul>
        {error && <ErrorMessage message={error} title={errorTitle} nextStep={errorNextStep} referenceId={errorReference}>
          {canCheckSubmission && <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={checkSubmissionStatus} disabled={busy}>Check submission status</button>}
        </ErrorMessage>}
      </section> : null}
    </main>

    {step < 2 && <div className="sticky-bar"><div className="mx-auto flex max-w-2xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      {step === 0 ? <><div className="text-center text-sm sm:text-left"><p className="font-semibold text-slate-900">{selectedCount} of {groups.length} positions chosen</p><p className="text-xs text-slate-600">{(picked[currentGroup ? keyOf(currentGroup) : '']?.length ?? 0) > 0 ? 'Selection saved on this page' : 'Choose candidates or abstain'}</p></div><div className="flex gap-2"><button type="button" className="btn btn-secondary flex-1 sm:flex-none" disabled={positionIndex === 0} onClick={() => setPositionIndex((i) => Math.max(0, i - 1))}>Previous</button><button type="button" className="btn btn-primary flex-1 sm:min-w-48" disabled={!currentGroup || (picked[keyOf(currentGroup)]?.length ?? 0) === 0} onClick={() => positionIndex < groups.length - 1 ? setPositionIndex((i) => i + 1) : goToStep(1)}>{positionIndex < groups.length - 1 ? 'Continue' : 'Review my choices'}</button></div></> : <><button type="button" className="btn btn-secondary w-full sm:w-auto" disabled={busy} onClick={() => goToStep(0)}>Go back</button><button type="button" className="btn btn-primary w-full sm:w-auto" disabled={busy || !complete} onClick={submit}>{busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}{busy ? 'Casting…' : 'Cast my vote'}</button></>}
    </div></div>}

    {manifestoModal && <div className="motion-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="manifesto-modal-title" onClick={() => setManifestoModal(null)}>
      <div className="motion-modal-panel max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-surface border border-slate-200 bg-white p-6 shadow-card" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4"><div className="flex items-center gap-3"><OptionAvatar label={manifestoModal.option.label} imageUrl={manifestoModal.option.imageUrl} /><div>{manifestoModal.position && <p className="text-sm font-semibold text-indigo-700">{manifestoModal.position}</p>}<h2 id="manifesto-modal-title" className="text-lg font-bold">{manifestoModal.option.label}</h2></div></div><button ref={manifestoCloseRef} type="button" onClick={() => setManifestoModal(null)} className="min-h-11 min-w-11 rounded-full hover:bg-slate-100" aria-label="Close candidate profile">✕</button></div>
        <p className="mt-4 whitespace-pre-line text-base leading-relaxed text-slate-700">{manifestoModal.option.description}</p><button type="button" className="btn btn-primary mt-5 w-full" onClick={() => setManifestoModal(null)}>Close profile</button>
      </div>
    </div>}
  </div>;
}
