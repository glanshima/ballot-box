'use client';

import { useState } from 'react';

type Channel = 'email' | 'sms' | 'whatsapp';
const LABEL: Record<Channel, string> = { email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' };
const STEPS = ['Identify', 'Verify', 'Select', 'Review', 'Done'];

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(body) }).catch(() => null);
  const data = (await res?.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res?.status ?? 0, data };
}

/** Shared-link claim flow: identify -> choose verification -> verify. The ballot itself is rendered by the server once the claim cookie exists. */
export function ClaimFlow({ token, title, venueNotice }: { token: string; title: string; venueNotice: boolean }) {
  const [step, setStep] = useState<'identify' | 'verify'>('identify');
  const [identifier, setIdentifier] = useState('');
  const [otpChannels, setOtpChannels] = useState<Channel[]>([]);
  const [method, setMethod] = useState<'otp' | 'code'>('code');
  const [channel, setChannel] = useState<Channel | null>(null);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (status: number, data: Record<string, unknown>, fallback: string) =>
    setError(status === 429 ? 'Too many attempts. Please wait a few minutes and try again.' : ((data.error as string) ?? fallback));

  async function identify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { status, data } = await post('/api/vote/claim/start', { token, identifier, action: 'options' });
    setBusy(false);
    if (status !== 200) return fail(status, data, 'This link is not available.');
    const ch = (data.otpChannels as Channel[]) ?? [];
    setOtpChannels(ch);
    setChannel(ch[0] ?? null);
    setMethod(ch.length ? 'otp' : 'code');
    setStep('verify');
  }

  async function sendOtp() {
    if (!channel) return;
    setBusy(true);
    setError(null);
    const { status, data } = await post('/api/vote/claim/start', { token, identifier, action: 'send_otp', channel });
    setBusy(false);
    if (status !== 200) return fail(status, data, 'Could not send a code. Please try again.');
    setSent((data.message as string) ?? null);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { status, data } = await post('/api/vote/claim/verify', { token, identifier, method, code });
    setBusy(false);
    if (status === 200 && data.alreadyVoted) return setError('You have already voted in this election.');
    if (status === 200) return window.location.reload(); // the server now sees the claim cookie and renders the ballot
    fail(status, data, 'That did not work. Check the details and try again.');
  }

  const active = step === 'identify' ? 0 : 1;
  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <ol className="mb-4 flex gap-1 text-xs text-slate-600" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === active ? 'step' : undefined} className={`flex-1 rounded px-1 py-1 text-center ${i === active ? 'bg-indigo-700 font-semibold text-white' : 'bg-slate-200'}`}>{s}</li>
        ))}
      </ol>
      <div className="card">
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
        {venueNotice && <p className="notice mt-2 text-sm text-amber-800">This election is voting at the venue. Scan the code on the screen first.</p>}

        {step === 'identify' ? (
          <form onSubmit={identify} className="mt-4 space-y-3">
            <div>
              <label htmlFor="identifier" className="label">Email or phone number</label>
              <input id="identifier" className="input" autoComplete="username" inputMode="email" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
              <p className="mt-1 text-xs text-slate-600">Use the one your election officer registered.</p>
            </div>
            {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
            <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : 'Continue'}</button>
          </form>
        ) : (
          <form onSubmit={verify} className="mt-4 space-y-4">
            {otpChannels.length > 0 ? (
              <fieldset className="space-y-2">
                <legend className="label">How do you want to verify?</legend>
                <label className="flex items-center gap-2 text-sm"><input type="radio" checked={method === 'otp'} onChange={() => setMethod('otp')} /> Send me a code</label>
                <label className="flex items-center gap-2 text-sm"><input type="radio" checked={method === 'code'} onChange={() => setMethod('code')} /> I have an access code</label>
              </fieldset>
            ) : (
              <p className="text-sm text-slate-700">Enter the personal access code your election officer gave you. No message is sent to your {identifier.includes('@') ? 'email' : 'phone'} from this page.</p>
            )}

            {method === 'otp' && (
              <div className="space-y-2">
                {otpChannels.length > 1 && (
                  <div role="radiogroup" aria-label="Send the code by" className="flex gap-3 text-sm">
                    {otpChannels.map((c) => (
                      <label key={c} className="flex items-center gap-1"><input type="radio" checked={channel === c} onChange={() => setChannel(c)} /> {LABEL[c]}</label>
                    ))}
                  </div>
                )}
                <button type="button" onClick={sendOtp} disabled={busy || !channel} className="btn btn-secondary w-full">{sent ? 'Send again' : channel ? `Send code by ${LABEL[channel]}` : 'Send code'}</button>
                {sent && <p role="status" className="text-sm text-slate-700">{sent}</p>}
              </div>
            )}

            <div>
              <label htmlFor="code" className="label">{method === 'otp' ? '6-digit code' : 'Access code'}</label>
              <input id="code" className="input tracking-widest" autoComplete="one-time-code" inputMode={method === 'otp' ? 'numeric' : 'text'} value={code} onChange={(e) => setCode(e.target.value)} required />
            </div>
            {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
            <div className="flex gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => { setStep('identify'); setError(null); setSent(null); setCode(''); }}>Back</button>
              <button className="btn btn-primary flex-1" disabled={busy}>{busy ? 'Checking…' : 'Verify'}</button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
