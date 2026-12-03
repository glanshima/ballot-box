'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Participant = 'voter' | 'nominator' | 'contestant';
type Method = 'email' | 'phone' | 'membership_number';

export function MembershipVerification({
  electionId, participant, method, phoneCheck = 'otp', numberFormat = 'alphanumeric', maxLength = 32,
}: {
  electionId: string; participant: Participant; method: Method; phoneCheck?: 'otp' | 'match';
  numberFormat?: 'numeric' | 'alphanumeric'; maxLength?: number;
}) {
  const router = useRouter();
  const [credential, setCredential] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<'credential' | 'match' | 'otp'>('credential');
  const [maskedPhone, setMaskedPhone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const res = await fetch('/api/membership/verify/start', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ electionId, participant, method, credential }) });
      const data = await res.json() as { ok?: boolean; mode?: 'match' | 'otp'; maskedPhone?: string; error?: string };
      if (!res.ok || !data.ok || !data.mode) { setError(data.error ?? 'Could not start verification. Check the details and try again.'); return; }
      setMode(data.mode); setMaskedPhone(data.maskedPhone ?? null);
    } catch { setError('Network problem. Please try again.'); }
    finally { setBusy(false); }
  }

  async function complete(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const res = await fetch('/api/membership/verify/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ electionId, participant, method, credential, phone: mode === 'match' ? phone : undefined, code: mode === 'otp' ? code : undefined }) });
      const data = await res.json() as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) { setError(data.error ?? 'Those details could not be verified. Check them and try again.'); return; }
      router.refresh();
    } catch { setError('Network problem. Please try again.'); }
    finally { setBusy(false); }
  }

  const label = method === 'membership_number' ? 'Membership number' : method === 'email' ? 'Registered email' : 'Registered phone';
  return <section className="card mt-6 space-y-4" aria-labelledby="member-verification-title">
    <div><h2 id="member-verification-title" className="text-lg font-bold">Verify your membership</h2><p className="hint mt-1">Use the contact details registered with your membership record.</p></div>
    {mode === 'credential' ? <form onSubmit={start} className="space-y-3">
      <label className="block"><span className="label">{label}</span><input className="input" required maxLength={method === 'membership_number' ? maxLength : 254} value={credential} onChange={(e) => setCredential(e.target.value)} autoComplete={method === 'email' ? 'email' : method === 'phone' ? 'tel' : 'off'} inputMode={method === 'membership_number' && numberFormat === 'numeric' ? 'numeric' : undefined}/></label>
      <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
    </form> : <form onSubmit={complete} className="space-y-3">
      {mode === 'match' ? <>
        <p className="text-sm text-slate-700">Registered phone: <strong>{maskedPhone ?? '••••'}</strong></p>
        <label className="block"><span className="label">Enter the full registered phone number</span><input className="input" type="tel" required maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel"/></label>
      </> : <>
        <p className="text-sm text-slate-700">A six-digit code was sent to the registered contact{maskedPhone ? ` ending ${maskedPhone}` : ''}. It expires in 10 minutes.</p>
        <label className="block"><span className="label">Verification code</span><input className="input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)}/></label>
      </>}
      <div className="flex flex-wrap gap-2"><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify'}</button><button className="btn btn-secondary" type="button" disabled={busy} onClick={() => { setMode('credential'); setCode(''); setPhone(''); setError(null); }}>Start over</button></div>
    </form>}
    {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
  </section>;
}
