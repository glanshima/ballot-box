'use client';

import Link from 'next/link';
import { useState } from 'react';
import { confirmOrganisationInvitationNotSent, runOrganisationApprovalStage } from '@/lib/actions/organisation-approval';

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

export function OrganisationApprovalFlow({ applicationId, reference, organisationName, invitationEmail, invitationRetryOnly = false, deliveryStatus = null, deliveryIsStale = false }: {
  applicationId: string;
  reference: string;
  organisationName: string;
  invitationEmail: string;
  invitationRetryOnly?: boolean;
  deliveryStatus?: 'sending' | 'sent' | 'failed' | 'unknown' | null;
  deliveryIsStale?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [completed, setCompleted] = useState<number[]>([]);
  const [current, setCurrent] = useState(0);
  const [error, setError] = useState('');
  const [duplicateBlocked, setDuplicateBlocked] = useState(false);
  const [message, setMessage] = useState('');
  const [finished, setFinished] = useState(false);
  const [currentDeliveryStatus, setCurrentDeliveryStatus] = useState(deliveryStatus);
  const [confirmNoDelivery, setConfirmNoDelivery] = useState(false);
  const [reconciling, setReconciling] = useState(false);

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
          if (stage === 3 && /duplicate|matching organisation|administrator account/i.test(result.error)) setDuplicateBlocked(true);
          if (stage === 8) {
            if (result.error.includes('outcome is unknown') || result.error.includes('outcome could not be confirmed')) setCurrentDeliveryStatus('unknown');
            else if (result.error.includes('already in progress')) setCurrentDeliveryStatus('sending');
            else if (result.error.includes('provider accepted')) setCurrentDeliveryStatus('sent');
            else setCurrentDeliveryStatus('failed');
          }
          setError(result.error);
          return;
        }
        setMessage(result.message);
      }
      setCurrent(8);
      setFinished(true);
    } catch {
      if (invitationRetryOnly || current === 8) setCurrentDeliveryStatus('unknown');
      setError('The connection was interrupted. Refresh and check the provider delivery logs before attempting another invitation.');
    } finally {
      setRunning(false);
    }
  }

  const staleSending = currentDeliveryStatus === 'sending' && deliveryIsStale;
  const needsReconciliation = currentDeliveryStatus === 'unknown' || staleSending;
  const waitingForAttempt = currentDeliveryStatus === 'sending' && !staleSending;

  async function reconcileNotSent() {
    if (!confirmNoDelivery || reconciling) return;
    setReconciling(true);
    setError('');
    try {
      const result = await confirmOrganisationInvitationNotSent(applicationId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCurrentDeliveryStatus('failed');
      setConfirmNoDelivery(false);
      setMessage(result.message);
    } catch {
      setError('We could not record the reconciliation. Refresh the page and check the invitation status before retrying.');
    } finally {
      setReconciling(false);
    }
  }

  const reconciliationPanel = (needsReconciliation || waitingForAttempt) ? (
    <div className="mt-4 space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">Check the previous invitation before sending again</p>
      <p>Check the recipient&apos;s delivery in Brevo under Transactional logs, or in Resend under Emails. Recipient: <strong className="break-all">{invitationEmail}</strong>.</p>
      {waitingForAttempt ? (
        <p>The previous attempt is still marked as processing. Wait at least 10 minutes from its start, refresh this page, and check the provider logs. Do not send another invitation yet.</p>
      ) : (
        <>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={confirmNoDelivery} onChange={(event) => setConfirmNoDelivery(event.target.checked)} className="mt-1" />
            <span>I checked the provider logs and confirmed that no setup invitation was accepted for this recipient.</span>
          </label>
          <button type="button" className="btn btn-secondary w-full" disabled={!confirmNoDelivery || reconciling} onClick={reconcileNotSent}>
            {reconciling ? 'Recording confirmation…' : 'Confirm no delivery and unlock retry'}
          </button>
        </>
      )}
    </div>
  ) : null;

  const progress = finished ? 360 : Math.min(359, Math.max(completed.length * 45, running ? current * 45 - 1 : 0));
  const activeLabel = finished ? 'Approval completed' : labels[Math.max(0, current - 1)] ?? 'Preparing approval';
  const duplicateAdminEmail = error.match(/Existing administrator:.*\\(([^)]+)\\)/i)?.[1] ?? null;

  const invitationActionLabel = currentDeliveryStatus === 'failed'
    ? 'Retry setup invitation'
    : currentDeliveryStatus === 'unknown' || currentDeliveryStatus === 'sending'
      ? 'Resolve setup invitation'
      : currentDeliveryStatus === 'sent' ? 'Invitation sent' : 'Send setup invitation';

  return (
    <>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
        {invitationRetryOnly ? invitationActionLabel : 'Approve application'}
      </button>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="approval-flow-title">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="approval-flow-title" className="text-lg font-bold text-slate-900">{finished ? (invitationRetryOnly ? 'Invitation sent' : 'Approval completed') : (invitationRetryOnly ? invitationActionLabel : 'Approve organisation')}</h2>
                <p className="mt-1 text-xs text-slate-500">{reference} · {organisationName}</p>
              </div>
              {!running && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(false)}>{finished ? 'Close' : 'Cancel'}</button>}
            </div>

            {!running && !finished && completed.length === 0 && !error ? (
              <div className="mt-5 space-y-4">
                {reconciliationPanel ?? (
                  <>
                    <p className="text-sm text-slate-700">{invitationRetryOnly ? 'The organisation is already approved. BallotBox will send a secure setup invitation to the designated System Admin without creating another organisation or administrator.' : 'BallotBox will validate this application, create the organisation and its designated System Admin, record the approval, and send the administrator a secure setup invitation.'}</p>
                    <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">The organisation will remain restricted until its payment is approved. Full election-management access will not be enabled by this approval.</div>
                    <p className="text-sm text-slate-600">The invitation will be sent to <strong>{invitationEmail}</strong> and will expire after 30 minutes.</p>
                    <button type="button" className="btn btn-primary w-full" onClick={start}>{invitationRetryOnly ? invitationActionLabel : 'Confirm and begin approval'}</button>
                  </>
                )}
              </div>
            ) : (
              <div className="mt-5">
                <div className="flex flex-col items-center gap-4 py-3">
                  <div className="relative h-56 w-56">
                    <div className={`absolute inset-0 rounded-full ${running ? 'animate-spin' : ''}`} style={{ background: `conic-gradient(#0f766e ${progress}deg, #e2e8f0 ${progress}deg 360deg)` }} />
                    <div className="absolute inset-[9px] grid place-items-center rounded-full bg-white px-5 text-center">
                      <div className="text-3xl font-bold tabular-nums text-teal-700">{progress}°</div>
                      <div className="mt-2 text-sm font-semibold leading-snug text-slate-900">{activeLabel}</div>
                      <div className="mt-2 text-xs text-slate-500">{finished ? (invitationRetryOnly ? 'Invitation sent' : '8 of 8 stages') : invitationRetryOnly ? 'Invitation retry' : `Stage ${Math.max(1, current)} of 8`}</div>
                    </div>
                  </div>
                  <p className="text-center text-sm text-slate-500">{running ? 'Please wait. Keep this page open while BallotBox processes the approval.' : finished ? (invitationRetryOnly ? 'The invitation was sent successfully.' : 'The organisation and administrator have been provisioned.') : 'Processing paused. Completed stages have been preserved.'}</p>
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

                {error && <div role="alert" className={`mt-4 rounded-lg border p-3 text-sm ${duplicateBlocked ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-red-200 bg-red-50 text-red-800'}`}>
                  <p className="font-semibold">{duplicateBlocked ? 'Approval paused: duplicate review required' : 'Approval could not continue'}</p>
                  <p className="mt-1">{error}</p>
                  {duplicateBlocked && <>
                    <p className="mt-2 text-sm">Do not resume approval yet. Compare the matching record(s) with this application and resolve the duplicate before running approval again.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {duplicateAdminEmail && <Link href={`/admin/admins?email=${encodeURIComponent(duplicateAdminEmail)}`} className="btn btn-primary btn-sm">Review matching administrator</Link>}
                      <Link href="/admin/organisations" className="btn btn-secondary btn-sm">Review organisations</Link>
                    </div>
                  </>}
                </div>}
                {reconciliationPanel}
                {message && !error && <p className="mt-3 text-sm text-slate-600">{message}</p>}
                {finished && <div className="mt-4 rounded-lg bg-teal-50 p-3 text-sm text-teal-900">{invitationRetryOnly ? 'The designated System Admin has been sent a fresh setup invitation.' : 'The organisation is approved. Its workspace remains restricted pending payment approval.'}</div>}
                {!running && !finished && !duplicateBlocked && !needsReconciliation && !waitingForAttempt && currentDeliveryStatus !== 'sent' && (
                  <button type="button" className="btn btn-primary mt-4 w-full" onClick={start}>{completed.length ? (invitationRetryOnly ? invitationActionLabel : 'Resume approval') : invitationRetryOnly ? invitationActionLabel : 'Retry approval'}</button>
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
