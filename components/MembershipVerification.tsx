'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CountryPhoneInput } from './CountryPhoneInput';
import { PinCodeInput } from './PinCodeInput';
import { HelpTip } from './HelpTip';
import { ErrorMessage } from './ErrorMessage';

type Participant = 'voter' | 'nominator' | 'contestant';
type Method = 'email' | 'phone' | 'membership_number';

export function MembershipVerification({
  electionId, participant, method, phoneCheck = 'otp', numberFormat = 'alphanumeric', maxLength = 32,
  sharedMembershipIdsEnabled = false,
}: {
  electionId: string; participant: Participant; method: Method; phoneCheck?: 'otp' | 'match';
  numberFormat?: 'numeric' | 'alphanumeric'; maxLength?: number;
  sharedMembershipIdsEnabled?: boolean;
}) {
  const router = useRouter();
  const [credential, setCredential] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<'credential' | 'match' | 'otp'>('credential');
  const [maskedPhone, setMaskedPhone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTitle, setErrorTitle] = useState<string | undefined>();
  const [errorNextStep, setErrorNextStep] = useState<string | undefined>();
  const [errorReference, setErrorReference] = useState<string | undefined>();

  async function start(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null); setErrorTitle(undefined); setErrorNextStep(undefined); setErrorReference(undefined);
    try {
      const res = await fetch('/api/membership/verify/start', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ electionId, participant, method, credential, contact: method === 'membership_number' && sharedMembershipIdsEnabled ? contact : undefined }) });
      const data = await res.json() as { ok?: boolean; mode?: 'match' | 'otp'; maskedPhone?: string; error?: string; title?: string; nextStep?: string; referenceId?: string };
      if (!res.ok || !data.ok || !data.mode) { setError(data.error ?? 'Could not start verification. Check the details and try again.'); setErrorTitle(data.title); setErrorNextStep(data.nextStep); setErrorReference(data.referenceId); return; }
      setMode(data.mode); setMaskedPhone(data.maskedPhone ?? null);
    } catch { setError('We could not reach the verification service.'); setErrorNextStep('Check your connection and continue again. Your details have not been submitted.'); }
    finally { setBusy(false); }
  }

  async function complete(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null); setErrorTitle(undefined); setErrorNextStep(undefined); setErrorReference(undefined);
    try {
      const res = await fetch('/api/membership/verify/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ electionId, participant, method, credential, contact: method === 'membership_number' && sharedMembershipIdsEnabled ? contact : undefined, phone: mode === 'match' ? phone : undefined, code: mode === 'otp' ? code.replace(/\s/g, '') : undefined }) });
      const data = await res.json() as { ok?: boolean; error?: string; title?: string; nextStep?: string; referenceId?: string };
      if (!res.ok || !data.ok) { setError(data.error ?? 'Those details could not be verified. Check them and try again.'); setErrorTitle(data.title); setErrorNextStep(data.nextStep); setErrorReference(data.referenceId); return; }
      router.refresh();
    } catch { setError('We could not confirm whether verification completed.'); setErrorNextStep('Refresh this page to check your verification status before entering the code again.'); }
    finally { setBusy(false); }
  }

  const label = method === 'membership_number' ? 'Membership number' : method === 'email' ? 'Registered email' : 'Registered phone';
  return <section className="card mt-6 space-y-4" aria-labelledby="member-verification-title">
    <div><div className="flex items-center gap-2"><h2 id="member-verification-title" className="text-lg font-bold">Verify your membership</h2><HelpTip label="Membership verification">{`Enter the membership number or registered contact selected for this election. Phone confirmation ${phoneCheck === 'match' ? 'asks you to enter the matching number shown on screen' : 'sends a one-time code'} according to the election setting.`}</HelpTip></div><p className="hint mt-1">Use the details registered with your membership record.</p></div>
    {mode === 'credential' ? <form onSubmit={start} className="form-stack">
      <label className="block"><span className="label">{label}</span><input className="input" required maxLength={method === 'membership_number' ? maxLength : 254} value={credential} onChange={(e) => setCredential(e.target.value)} autoComplete={method === 'email' ? 'email' : method === 'phone' ? 'tel' : 'off'} inputMode={method === 'membership_number' && numberFormat === 'numeric' ? 'numeric' : undefined}/></label>
      {method === 'membership_number' && sharedMembershipIdsEnabled && <><CountryPhoneInput label="Your registered phone number" onValueChange={setContact} layout="stacked" required /><p className="hint">Enter the phone registered to you. This identifies your own record when two people share a membership number.</p></>}
      <button className="btn btn-primary w-full" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
    </form> : <form onSubmit={complete} className="form-stack">
      {mode === 'match' ? <>
        <p className="inline-flex min-h-11 w-fit items-center rounded-full border border-slate-300 bg-slate-50 px-4 text-sm text-slate-800">Registered phone <strong className="ml-2">{maskedPhone ?? '••••'}</strong></p>
        <CountryPhoneInput label="Registered phone" onValueChange={setPhone} layout="stacked" />
      </> : <>
        <p className="text-sm text-slate-700">A six-digit code was sent to the registered contact{maskedPhone ? ` ending ${maskedPhone}` : ''}. It expires in 10 minutes.</p>
        <fieldset><legend className="label">Verification code</legend><PinCodeInput value={code.replace(/\s/g, '')} onChange={(next) => setCode(next.replace(/\s/g, ''))} length={6} pattern="numeric" label="Verification code" autoComplete="one-time-code" /></fieldset>
      </>}
      <div className="space-y-1"><button className="btn btn-primary w-full" type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify'}</button><button className="min-h-11 w-full text-sm font-semibold text-indigo-700 underline" type="button" disabled={busy} onClick={() => { setMode('credential'); setCode(''); setPhone(''); setError(null); setErrorTitle(undefined); setErrorNextStep(undefined); setErrorReference(undefined); }}>Start over</button></div>
    </form>}
    {error && <ErrorMessage message={error} title={errorTitle} nextStep={errorNextStep} referenceId={errorReference} />}
  </section>;
}
