'use client';

import { useState } from 'react';
import { ImageUploader } from '@/components/ImageUploader';
import { HelpTip } from '@/components/HelpTip';import { CountryPhoneInput } from '@/components/CountryPhoneInput';import { LocalTime } from '@/components/LocalTime';
import { nomineeContactError, type NomineeContactRequirement } from '@/lib/nomination-contact';type Up = { url: string; path: string } | null;

export function NominationForm({
  electionId,
  positions,
  requireEvidence,
  closesAt,
  contactRequirement,  candidateType = 'legacy',  eligibilityCriteria = [],}: {
  electionId: string;
  positions: string[];
  requireEvidence: boolean;
  closesAt: string | null;
  contactRequirement: NomineeContactRequirement;  candidateType?: 'legacy' | 'member' | 'external';  eligibilityCriteria?: string[];}) {
  const [photo, setPhoto] = useState<Up>(null);
  const [receipt, setReceipt] = useState<Up>(null);
  const [manifestoLen, setManifestoLen] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const formData = new FormData(e.currentTarget);    const contactError = nomineeContactError(contactRequirement, String(formData.get('email') ?? ''), String(formData.get('phone') ?? ''));    if (contactError) return setError(contactError);    if (!photo) return setError('Please upload your photo.');
    if (requireEvidence && !receipt) return setError('Please upload evidence of form purchase.');
    const fd = formData;    const s = (k: string) => {
      const v = String(fd.get(k) ?? '').trim();
      return v === '' ? undefined : v;
    };
    setBusy(true);
    try {
      const res = await fetch('/api/nominations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          electionId,
          candidateType,          eligibilityAccepted: fd.get('eligibilityAccepted') === 'on',          fullName: s('fullName'),
          email: s('email'),
          phone: s('phone'),
          position: s('position'),
          manifesto: s('manifesto'),
          receiptReference: s('receiptReference'),
          photoUrl: photo.url,
          photoPath: photo.path,
          receiptUrl: receipt?.url,
          receiptPath: receipt?.path,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) setDone(true);
      else setError(data.error ?? 'Could not submit your nomination. Please try again.');
    } catch {
      setError('Network problem. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="card mt-6 text-center sm:p-8" role="status">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
          </svg>
        </div>
        <h2 className="mt-4 text-xl font-bold text-slate-900">Nomination received</h2>
        <p className="mt-2 text-sm text-slate-600">
          Thank you. The election organisers will review your submission and notify you once approved.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="card mt-6 space-y-5 pb-24">      <input type="hidden" name="candidateType" value={candidateType} />      <details className="rounded-control border border-slate-200 bg-slate-50 p-3">        <summary className="cursor-pointer text-sm font-semibold text-slate-800">What happens with this information?</summary>        <p className="mt-2 text-sm leading-relaxed text-slate-700">Your details are shared with the election organisers for review. If your nomination is approved, your name, photo and manifesto may appear on the ballot.</p>      </details>      {eligibilityCriteria.length > 0 && <fieldset className="rounded-lg border border-indigo-200 bg-indigo-50 p-4">        <legend className="px-1 text-sm font-semibold">Eligibility requirements</legend>        <ul className="list-disc space-y-1 pl-5 text-sm">{eligibilityCriteria.map((rule, i) => <li key={i}>{rule}</li>)}</ul>        <label className="mt-3 flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" name="eligibilityAccepted" required /><span>I confirm that I meet these requirements.</span></label>      </fieldset>}      {closesAt && (
        <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <span className="font-medium">Nominations close</span>
          <span className="font-semibold text-slate-900"><LocalTime iso={closesAt} /></span>
        </div>
      )}

      <section className="space-y-4"><h2 className="text-lg font-bold">Nominee</h2>      <div>        <label htmlFor="fullName" className="label">Full name <span aria-hidden="true">*</span></label>        <input id="fullName" name="fullName" className="input" required maxLength={200} autoComplete="name" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">        <div>          <label htmlFor="email" className="label">Email {contactRequirement === 'email' ? <span aria-hidden="true">*</span> : <span className="font-normal text-slate-500">(optional)</span>}</label>          <input id="email" name="email" type="email" className="input" required={contactRequirement === 'email'} maxLength={254} autoComplete="email" />        </div>
        <CountryPhoneInput id="phone" label={`Phone${contactRequirement === 'phone' ? ' *' : ''}`} required={contactRequirement === 'phone'} layout="stacked" />      </div>
      {contactRequirement === 'either' && <p className="hint">Provide an email address or phone number. You may enter both.</p>}
      </section>
      <section className="space-y-4"><h2 className="text-lg font-bold">Position</h2>      {positions.length > 0 && (        <div>          <label htmlFor="position" className="label">Position <span aria-hidden="true">*</span></label>          <select id="position" name="position" className="input" required defaultValue="">
            <option value="" disabled>Select a position</option>
            {positions.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </div>
      )}

      <div>
        <div className="flex items-center justify-between">
          <label htmlFor="manifesto" className="label">Short bio / manifesto</label>
          <span className="text-xs text-slate-500 tabular-nums">{manifestoLen} / 1,500</span>
        </div>
        <textarea
          id="manifesto"
          name="manifesto"
          rows={4}
          maxLength={1500}
          className="input"
          onChange={(e) => setManifestoLen(e.target.value.length)}
        />
        <p className="hint">Shown to voters on the ballot if your nomination is approved.</p>
      </div>
      </section>
      <section className="space-y-4"><div className="flex items-center gap-2"><h2 className="text-lg font-bold">Your proof</h2><HelpTip label="Nomination evidence">The photo may appear on the ballot if your nomination is approved. Any requested purchase evidence is for organiser review; the form indicates whether it is required.</HelpTip></div>      <ImageUploader        kind="nomination-photo"
        electionId={electionId}
        label="Your photo"
        required
        hint="A clear head-and-shoulders photo. JPEG, PNG or WebP."
        urlName="photoUrl"
        pathName="photoPath"
        onChange={setPhoto}
      />

      <fieldset className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
        <legend className="px-1.5 text-sm font-semibold text-slate-800">
          Evidence of nomination-form purchase{requireEvidence ? ' *' : ' (optional)'}
        </legend>
        <div>
          <label htmlFor="receiptReference" className="label">Receipt / reference number</label>
          <input id="receiptReference" name="receiptReference" className="input" maxLength={100} />
        </div>
        <ImageUploader
          kind="nomination-receipt"
          electionId={electionId}
          label="Receipt or proof of payment"
          required={requireEvidence}
          hint="Photo or PDF, up to 2 MB."
          urlName="receiptUrl"
          pathName="receiptPath"
          onChange={setReceipt}
        />
      </fieldset>
      </section>
      {error && (
        <p role="alert" aria-live="polite" className="rounded-control border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">          {error}
        </p>
      )}

      <div className="sticky-bar"><button type="submit" className="btn btn-primary w-full" disabled={busy}>        {busy ? 'Submitting…' : 'Submit nomination'}      </button></div>    </form>
  );
}
