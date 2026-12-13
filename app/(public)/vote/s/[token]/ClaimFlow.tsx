'use client';

import { useState } from 'react';
import { MemberPinSetup } from './MemberPinSetup';
import { VoterHeader, type VoterBranding } from '@/components/VoterHeader';
import { HelpTip } from '@/components/HelpTip';
import { PinCodeInput } from '@/components/PinCodeInput';
import { LocalTimeWindow } from '@/components/LocalTimeWindow';
import { ElectionVotingWindow } from '@/components/ElectionVotingWindow';
import { ErrorMessage } from '@/components/ErrorMessage';

type Channel = 'email' | 'sms' | 'whatsapp';
const LABEL: Record<Channel, string> = { email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' };
const STEPS = ['Identify', 'Verify', 'Select', 'Review', 'Done'];

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(body) }).catch(() => null);
  const data = (await res?.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res?.status ?? 0, data };
}

/** Shared-link claim flow: identify -> choose verification -> verify. The ballot itself is rendered by the server once the claim cookie exists. */
export function ClaimFlow({ token, title, venueNotice, setupBeforeOpen = false, pinMode = setupBeforeOpen, initialIdentifier = '', memberMode = false, pinPattern = 'numeric', pinLength = 6, votingWindow = '', branding }: { token: string; title: string; venueNotice: boolean; setupBeforeOpen?: boolean; pinMode?: boolean; initialIdentifier?: string; memberMode?: boolean; pinPattern?: 'numeric' | 'alphanumeric'; pinLength?: number; votingWindow?: string; branding: VoterBranding }) {
  const [step, setStep] = useState<'identify' | 'verify'>(initialIdentifier ? 'verify' : 'identify');
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [otpChannels, setOtpChannels] = useState<Channel[]>([]);
  const [method, setMethod] = useState<'otp' | 'code'>('code');
  const [channel, setChannel] = useState<Channel | null>(null);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<{ title?: string; nextStep?: string; referenceId?: string; operationMayHaveChanged?: boolean }>({});
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinSet, setPinSet] = useState(false);
  const [pinAlreadySet, setPinAlreadySet] = useState(false);
  const [pinAuthorized, setPinAuthorized] = useState(false);
  const [pinIntent, setPinIntent] = useState<'setup' | 'change'>('setup');
  const [resetPin, setResetPin] = useState(false);
  const [windowStart, windowEnd] = votingWindow.split(' and ');
  const localWindow = windowStart && windowEnd ? <LocalTimeWindow opensAt={windowStart} closesAt={windowEnd} /> : null;
  const votingSchedule = windowStart && windowEnd ? <ElectionVotingWindow opensAt={windowStart} closesAt={windowEnd} status={setupBeforeOpen ? 'draft' : 'open'} /> : null;

  const clearError = () => { setError(null); setErrorDetails({}); };
  const fail = (status: number, data: Record<string, unknown>, fallback: string, operationMayHaveChanged = false) => {
    setError(status === 0 ? 'The connection ended before we could confirm the request.' : status === 429 ? 'Too many attempts. Please wait a few minutes and try again.' : ((data.error as string) ?? fallback));
    setErrorDetails({ title: typeof data.title === 'string' ? data.title : undefined,
      nextStep: status === 0 ? 'Check the current PIN or verification status before trying again.' : typeof data.nextStep === 'string' ? data.nextStep : undefined,
      referenceId: typeof data.referenceId === 'string' ? data.referenceId : undefined,
      operationMayHaveChanged: operationMayHaveChanged || data.operationMayHaveChanged === true });
  };

  async function identify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    clearError();
    const { status, data } = await post('/api/vote/claim/start', { token, identifier, action: 'options' });
    setBusy(false);
    if (status !== 200) return fail(status, data, 'This link is not available.');
    const ch = (data.otpChannels as Channel[]) ?? [];
    setOtpChannels(ch);
    setChannel(ch[0] ?? null);
    setMethod(setupBeforeOpen ? 'otp' : 'code');
    setStep('verify');
  }

  async function sendOtp() {
    if (!channel) return;
    setBusy(true);
    clearError();
    const { status, data } = await post('/api/vote/claim/start', { token, identifier, action: 'send_otp', channel });
    setBusy(false);
    if (status !== 200) return fail(status, data, 'Could not send a code. Please try again.');
    setSent((data.message as string) ?? null);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    clearError();
    const { status, data } = await post('/api/vote/claim/verify', { token, identifier, method, code });
    setBusy(false);
    if (status === 200 && data.alreadyVoted) return setError('You have already voted in this election.');
    if (status === 200) return window.location.reload(); // the server now sees the claim cookie and renders the ballot
    fail(status, data, 'That did not work. Check the details and try again.');
  }

  async function setupPin(e: React.FormEvent) {
    e.preventDefault();
    if (pin !== pinConfirm) return setError('The PIN entries do not match.');
    setBusy(true);
    clearError();
    const body = setupBeforeOpen
      ? { mode: 'grant', token, pin: pin.replace(/\s/g, '') }
      : { token, identifier, otp: code, pin: pin.replace(/\s/g, ''), intent: 'change' };
    const { status, data } = await post('/api/vote/claim/pin', body);
    setBusy(false);
    if (status !== 200) return fail(status, data, 'Could not set your PIN. Check the code and try again.', true);
    setPinSet(true);
  }

  async function checkPinOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); clearError();
    const { status, data } = await post('/api/vote/claim/pin/check', { token, identifier, otp: code, intent: pinIntent });
    setBusy(false);
    if (status !== 200) return fail(status, data, 'Could not verify the code. Please try again.');
    if (data.alreadySet && pinIntent === 'setup') return setPinAlreadySet(true);
    setPinAuthorized(true);
  }

  const active = step === 'identify' ? 0 : setupBeforeOpen ? (pinSet || pinAuthorized ? 2 : 1) : 1;
  const progressSteps = setupBeforeOpen ? ['Identify', 'Verify', 'Set PIN'] : STEPS;
  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <VoterHeader title={title} {...branding} />
      {votingSchedule}
      <ol className="mb-4 flex gap-1 text-xs text-slate-600" aria-label="Progress">
        {progressSteps.map((s, i) => (
          <li key={s} aria-current={i === active ? 'step' : undefined} className={`flex min-h-10 flex-1 items-center justify-center gap-1 rounded-full px-1 py-1 text-center ${i === active ? 'bg-indigo-900 font-semibold text-white' : 'bg-slate-100 text-slate-600'}`}><span className="h-2 w-2 rounded-full bg-current" aria-hidden="true" /><span className={i === active ? '' : 'hidden sm:inline'}>{s}</span></li>
        ))}
      </ol>
      <div className="card">
        <div className="flex items-center gap-2"><h1 className="text-xl font-bold text-indigo-950">{setupBeforeOpen ? 'Get ready to vote' : 'Access your ballot'}</h1><HelpTip label="PIN and ballot access">Your PIN is stored as a secure hash and is not visible to election administrators. For pre-election setup, set it once and return to this same link when voting opens; you can change it after verifying your registered contact.</HelpTip></div>
        {setupBeforeOpen && <p className="mt-2 rounded bg-indigo-50 p-3 text-sm text-indigo-950">Set up your private {pinLength}-character PIN once. If it is already set, verify your registered contact and we&apos;ll remind you when to come back. The ballot and candidate choices stay hidden until voting opens.</p>}
        {venueNotice && <p className="notice mt-2 text-sm text-amber-800">This election is voting at the venue. Scan the code on the screen first.</p>}

        {memberMode && resetPin ? (
          <MemberPinSetup token={token} beforeOpen={false} pinPattern={pinPattern} pinLength={pinLength} votingWindow={votingWindow} />
        ) : pinMode && pinSet ? (
          <div className="mt-4 space-y-3 rounded bg-green-50 p-3 text-sm text-green-900" role="status"><p>Your PIN is set. Keep it private. {setupBeforeOpen ? <>Come back to this same link when voting opens{localWindow ? <> between {localWindow}</> : ''}.</> : 'Continue with your PIN to enter the ballot.'}</p>{setupBeforeOpen ? <button type="button" className="btn btn-secondary w-full" onClick={() => { setPinSet(false); setPinIntent('change'); setPinAuthorized(false); setCode(''); setPin(''); setPinConfirm(''); setSent(null); }}>Change PIN</button> : <button type="button" className="btn btn-primary w-full" onClick={() => { setPinSet(false); setMethod('code'); setCode(''); setPin(''); setPinConfirm(''); setSent(null); }}>Continue with my PIN</button>}</div>
        ) : setupBeforeOpen && pinAlreadySet ? (
          <div className="mt-4 space-y-3 rounded bg-green-50 p-3" role="status"><h2 className="font-semibold text-green-950">PIN setup complete</h2><p className="text-sm text-green-900">Your PIN is already set. Come back to this same link when voting opens{localWindow ? <> between {localWindow}</> : ''}.</p><button type="button" className="btn btn-secondary w-full" onClick={() => { setPinAlreadySet(false); setPinAuthorized(false); setPinIntent('change'); setCode(''); setPin(''); setPinConfirm(''); setSent(null); clearError(); }}>Change PIN</button></div>
        ) : pinMode && step === 'verify' && (setupBeforeOpen || method === 'otp') ? (
          <form onSubmit={setupBeforeOpen && !pinAuthorized ? checkPinOtp : setupPin} className="mt-4 space-y-3">
            {!setupBeforeOpen && <label className="flex items-center gap-2 text-sm"><input type="radio" checked={method === 'code'} onChange={() => { setMethod('code'); clearError(); }} /> I already have a PIN</label>}
            <p className="text-sm text-slate-700">{setupBeforeOpen ? 'Verify your registered contact first. If your PIN is already set, we will show a reminder instead of asking you to set it again.' : 'Enter a verification code sent to your registered contact, then choose a replacement PIN.'}</p>
            {!setupBeforeOpen && otpChannels.length > 1 && <div className="flex gap-3 text-sm">{otpChannels.map((c) => <label key={c} className="flex items-center gap-1"><input type="radio" checked={channel === c} onChange={() => setChannel(c)} />{LABEL[c]}</label>)}</div>}
              {setupBeforeOpen && !pinAuthorized && <>
              <button type="button" onClick={sendOtp} disabled={busy || !channel} className="btn btn-secondary w-full">{sent ? 'Send code again' : `Send verification code by ${channel ? LABEL[channel] : 'message'}`}</button>
              {sent && <p role="status" className="text-sm text-slate-700">{sent}</p>}
              <div><label htmlFor="code" className="label">Verification code</label><input id="code" className="input tracking-widest" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required /></div>
            </>}
              {(!setupBeforeOpen || pinAuthorized) && <>
              {!setupBeforeOpen && <div><label htmlFor="code" className="label">Verification code</label><input id="code" className="input tracking-widest" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required /></div>}
              <fieldset><legend className="label">Choose a {pinLength}-character PIN</legend><PinCodeInput value={pin} onChange={setPin} length={pinLength} pattern={pinPattern} label="New PIN" masked /></fieldset>
              <fieldset><legend className="label">Confirm your PIN</legend><PinCodeInput value={pinConfirm} onChange={setPinConfirm} length={pinLength} pattern={pinPattern} label="Confirm PIN" masked /></fieldset>
            </>}
            <button className="btn btn-primary w-full" disabled={busy}>{busy ? (setupBeforeOpen && !pinAuthorized ? 'Checking code…' : 'Saving securely…') : setupBeforeOpen && !pinAuthorized ? 'Verify code' : 'Save PIN'}</button>
            {error && <ErrorMessage message={error} {...errorDetails} />}
            <button type="button" className="btn btn-secondary w-full" onClick={() => { setStep('identify'); setCode(''); setPin(''); setPinConfirm(''); setPinAuthorized(false); clearError(); }}>Back</button>
          </form>
        ) : pinMode && step === 'verify' ? (
          <form onSubmit={verify} className="mt-4 space-y-3">
            {!setupBeforeOpen && !memberMode && <label className="flex items-center gap-2 text-sm"><input type="radio" checked={method === 'otp'} onChange={() => setMethod('otp')} /> Set or reset my PIN using a verification code</label>}
            {memberMode && <p className="text-sm text-slate-700">Membership verified. Enter your private PIN to continue.</p>}
            <span className="label">Your {pinLength}-character PIN</span>
              <PinCodeInput value={code.replace(/\s/g, '')} onChange={(next) => setCode(next.replace(/\s/g, ''))} length={pinLength} pattern={pinPattern} label="Your PIN" autoComplete="one-time-code" masked />
            {error && <ErrorMessage message={error} {...errorDetails} />}
              <div className="flex gap-2">{!memberMode && <button type="button" className="btn btn-secondary" onClick={() => { setStep('identify'); setPinIntent('setup'); setPinAlreadySet(false); setPinAuthorized(false); setSent(null); setCode(''); setPin(''); setPinConfirm(''); setPinSet(false); clearError(); }}>Back</button>}<button className="btn btn-primary flex-1" disabled={busy}>{busy ? 'Checking…' : 'Continue to vote'}</button></div>
            {memberMode && <button type="button" className="btn btn-secondary w-full" onClick={() => setResetPin(true)}>Forgot PIN? Reset it</button>}
          </form>
        ) : pinMode ? (
          <form onSubmit={identify} className="mt-4 space-y-3">
            <div><label htmlFor="identifier" className="label">Registered email or phone number</label><input id="identifier" className="input" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required /><p className="mt-1 text-xs text-slate-600">We will send a verification code to the registered contact. Your PIN is private and cannot be viewed by election administrators.</p></div>
            {error && <ErrorMessage message={error} {...errorDetails} />}
            <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : 'Continue to PIN setup'}</button>
          </form>
        ) : (
        step === 'identify' ? (
          <form onSubmit={identify} className="mt-4 space-y-3">
            <div>
              <label htmlFor="identifier" className="label">Email or phone number</label>
              <input id="identifier" className="input" autoComplete="username" inputMode="email" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
              <p className="mt-1 text-xs text-slate-600">Use the one your election officer registered.</p>
            </div>
            {error && <ErrorMessage message={error} {...errorDetails} />}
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
            {error && <ErrorMessage message={error} {...errorDetails} />}
            <div className="flex gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => { setStep('identify'); clearError(); setSent(null); setCode(''); }}>Back</button>
              <button className="btn btn-primary flex-1" disabled={busy}>{busy ? 'Checking…' : 'Verify'}</button>
            </div>
          </form>
        ))}
      </div>
    </main>
  );
}
