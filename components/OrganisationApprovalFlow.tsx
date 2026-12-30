'use client';

import { useState } from 'react';
import { runOrganisationApprovalStage } from '@/lib/actions/organisation-approval';

const labels = [
  'Validating application and approval authority',
  'Checking official email verification',
  'Checking for duplicate organisations and administrators',
  'Creating the organisation record',
  'Creating the designated System Admin account',
  'Linking the administrator and applying pre-payment restrictions',
  'Recording approval and audit history',
  'Generating and sending the setup invitation',
];

export function OrganisationApprovalFlow({ applicationId, reference, organisationName, officialEmail, invitationRetryOnly = false }: {
  applicationId: string;
  reference: string;
  organisationName: string;
  officialEmail: string;
  invitationRetryOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [completed, setCompleted] = useState<number[]>([]);
  const [current, setCurrent] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [finished, setFinished] = useState(false);

  async function start() {
    if (running) return;
    setRunning(true);
    setError('');
    setMessage('');
    setFinished(false);
    setOpen(true);
    try {
      for (let stage = invitationRetryOnly ? 8 : 1; stage <= 8; stage += 1) {
        if (completed.includes(stage)) continue;
        setCurrent(stage);
        const result = await runOrganisationApprovalStage(applicationId, stage);
        setCompleted(result.completedStages);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setMessage(result.message);
      }
      setCurrent(8);
      setFinished(true);
    } catch {
      setError('The connection was interrupted. You can safely retry; completed stages will not be repeated.');
    } finally {
      setRunning(false);
    }
  }

  const progress = finished ? 360 : Math.min(360, completed.length * 45);
  const activeLabel = finished ? 'Approval completed' : labels[Math.max(0, current - 1)] ?? 'Preparing approval';

  return (
    <>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        {invitationRetryOnly ? 'Retry setup invitation' : 'Approve application'}
      </button>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="approval-flow-title">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="approval-flow-title" className="text-lg font-bold text-slate-900">{finished ? (invitationRetryOnly ? 'Invitation sent' : 'Approval completed') : (invitationRetryOnly ? 'Retry setup invitation' : 'Approve organisation')}</h2>
                <p className="mt-1 text-xs text-slate-500">{reference} · {organisationName}</p>
              </div>
              {!running && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(false)}>{finished ? 'Close' : 'Cancel'}</button>}
            </div>

            {!running && !finished && completed.length === 0 && !error ? (
              <div className="mt-5 space-y-4">
                <p className="text-sm text-slate-700">{invitationRetryOnly ? 'The organisation is already approved. BallotBox will issue a fresh secure setup invitation to the designated System Admin without creating another organisation or administrator.' : 'BallotBox will validate this application, create the organisation and its designated System Admin, record the approval, and send the administrator a secure setup invitation.'}</p>
                <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">The organisation will remain restricted until its payment is approved. Full election-management access will not be enabled by this approval.</div>
                <p className="text-sm text-slate-600">The invitation will be sent to <strong>{officialEmail}</strong> and will expire after 30 minutes.</p>
                <button type="button" className="btn btn-primary w-full" onClick={start}>{invitationRetryOnly ? 'Send fresh setup invitation' : 'Confirm and begin approval'}</button>
              </div>
            ) : (
              <div className="mt-5">
                <div className="flex flex-col items-center gap-4 py-3">
                  <div className="relative grid h-56 w-56 place-items-center rounded-full" style={{ background: `conic-gradient(#0f766e ${progress}deg, #e2e8f0 ${progress}deg 360deg)` }}>
                    <div className="absolute inset-[9px] grid place-items-center rounded-full bg-white px-5 text-center">
                      <div className="text-3xl font-bold tabular-nums text-teal-700">{progress}°</div>
                      <div className="mt-2 text-sm font-semibold leading-snug text-slate-900">{activeLabel}</div>
                      <div className="mt-2 text-xs text-slate-500">{finished ? (invitationRetryOnly ? 'Invitation sent' : '8 of 8 stages') : invitationRetryOnly ? 'Invitation retry' : `Stage ${Math.max(1, current)} of 8`}</div>
                    </div>
                  </div>
                  <p className="text-center text-sm text-slate-500">{running ? 'Please wait. Keep this page open while BallotBox processes the approval.' : finished ? '{invitationRetryOnly ? 'The invitation was sent successfully.' : 'The organisation and administrator have been provisioned.'}' : 'Processing paused. Completed stages have been preserved.'}</p>
                </div>

                <ol className="mt-2 space-y-2">
                  {labels.map((label, index) => {
                    const done = completed.includes(index + 1);
                    const active = running && current === index + 1;
                    return <li key={label} className="flex items-center gap-2 text-sm">
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs ${done ? 'bg-teal-100 text-teal-800' : active ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500'}`}>{done ? '✓' : index + 1}</span>
                      <span className={done ? 'text-slate-500' : active ? 'font-semibold text-slate-900' : 'text-slate-600'}>{label}</span>
                    </li>;
                  })}
                </ol>

                {error && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
                {message && !error && <p className="mt-3 text-sm text-slate-600">{message}</p>}
                {finished && <div className="mt-4 rounded-lg bg-teal-50 p-3 text-sm text-teal-900">{invitationRetryOnly ? 'The designated System Admin has been sent a fresh setup invitation.' : 'The organisation is approved. Its workspace remains restricted pending payment approval.'}</div>}
                {!running && !finished && (
                  <button type="button" className="btn btn-primary mt-4 w-full" onClick={start}>{completed.length ? 'Resume approval' : 'Retry approval'}</button>
                )}
                {finished && <button type="button" className="btn btn-primary mt-4 w-full" onClick={() => window.location.reload()}>Return to applications</button>}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
