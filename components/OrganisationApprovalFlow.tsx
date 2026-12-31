'use client';

import Link from 'next/link';
import { useState } from 'react';
import { confirmOrganisationInvitationNotSent, correctOrganisationDesignatedAdminEmail, getOrganisationDuplicateReview, resolveOrganisationDuplicateReview, runOrganisationApprovalStage, type DuplicateReviewData } from '@/lib/actions/organisation-approval';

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
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewStep, setReviewStep] = useState(1);
  const [reviewData, setReviewData] = useState<DuplicateReviewData | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [correctedEmail, setCorrectedEmail] = useState('');

  async function openDuplicateReview() {
    setReviewOpen(true); setReviewStep(1); setReviewLoading(true); setReviewError('');
    const result = await getOrganisationDuplicateReview(applicationId);
    if (result.ok) setReviewData(result.data); else setReviewError(result.error);
    setReviewLoading(false);
  }

  async function saveCorrectedAdminEmail() {
    if (!reviewData?.administrator || !reviewConfirmed || reviewSaving) return;
    setReviewSaving(true); setReviewError('');
    const result = await correctOrganisationDesignatedAdminEmail(applicationId, correctedEmail);
    if (!result.ok) { setReviewError(result.error); setReviewSaving(false); return; }
    setMessage(result.message);
    setReviewOpen(false); setReviewSaving(false);
    setError(''); setDuplicateBlocked(false); setCompleted([1, 2]);
  }

  async function confirmDuplicateResolution() {
    if (!reviewData?.administrator || !reviewConfirmed || reviewSaving) return;
    setReviewSaving(true); setReviewError('');
    const result = await resolveOrganisationDuplicateReview(applicationId, reviewData.administrator.id);
    if (!result.ok) { setReviewError(result.error); setReviewSaving(false); return; }
    setMessage(result.message);
    setReviewOpen(false); setReviewSaving(false);
    setError(''); setDuplicateBlocked(false); setCompleted([1,2,3]);
  }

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
  const duplicateAdminEmail = error.match(/Existing administrator:.*\(([^)]+)\)/i)?.[1] ?? null;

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
      {reviewOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="duplicate-review-title">
          <div className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="flex items-start justify-between gap-3"><div><h2 id="duplicate-review-title" className="text-lg font-bold text-slate-900">Duplicate review</h2><p className="text-xs text-slate-500">{reference} · Step {reviewStep} of 4</p></div><button type="button" className="btn btn-secondary btn-sm" onClick={()=>setReviewOpen(false)}>Close</button></div>
            <div className="mt-4 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-teal-600" style={{width:`${reviewStep*25}%`}} /></div>
            {reviewLoading ? <p className="py-8 text-sm text-slate-600">Loading matching records…</p> : reviewError && !reviewData ? <p role="alert" className="mt-4 text-sm text-red-700">{reviewError}</p> : reviewData && <>
              {reviewStep===1 && <section className="mt-5 space-y-3 text-sm"><h3 className="font-semibold">1. Application identity</h3><p><b>Organisation:</b> {reviewData.application.organisationName}</p><p><b>Official email:</b> {reviewData.application.officialEmail}</p><p><b>Proposed administrator:</b> {reviewData.application.designatedAdminName}</p><p><b>Administrator email:</b> {reviewData.application.designatedAdminEmail}</p><p className="rounded-lg bg-amber-50 p-3 text-amber-900">The administrator email already belongs to an existing account. Review that account before deciding.</p></section>}
              {reviewStep===2 && <section className="mt-5 space-y-3 text-sm"><h3 className="font-semibold">2. Existing administrator</h3>{reviewData.administrator ? <><p><b>Name:</b> {reviewData.administrator.name}</p><p><b>Email:</b> {reviewData.administrator.email}</p><p><b>Role:</b> {reviewData.administrator.role}</p><p><b>Account status:</b> {reviewData.administrator.accountStatus}</p><p><b>Active:</b> {reviewData.administrator.isActive ? 'Yes' : 'No'}</p><div><b>Current organisation assignments</b>{reviewData.administrator.assignments.length ? <ul className="mt-1 list-disc pl-5">{reviewData.administrator.assignments.map((x,i)=><li key={i}>{x.organisationName} — {x.status}</li>)}</ul> : <p>No organisation assignments.</p>}</div></> : <p>No matching administrator account was found. Refresh and rerun the duplicate check.</p>}</section>}
              {reviewStep===3 && <section className="mt-5 space-y-3 text-sm"><h3 className="font-semibold">3. Resolve the account conflict</h3>{reviewData.administrator?.role==='system_admin' && reviewData.administrator.isActive ? <><p>Only reuse this account if it belongs to the exact person the organisation has designated and that person is authorised to administer it.</p><p className="rounded-lg bg-amber-50 p-3 text-amber-900">Reusing the account adds an organisation assignment. It does not change credentials or send another setup invitation.</p><label className="flex items-start gap-2"><input type="checkbox" checked={reviewConfirmed} onChange={e=>setReviewConfirmed(e.target.checked)} className="mt-1"/><span>I independently verified this is the same authorised person.</span></label></> : <><p className="rounded-lg bg-amber-50 p-3 text-amber-900">This account cannot be reused as the organisation&apos;s System Admin because its role is {reviewData.administrator?.role ?? 'not available'} and its status is {reviewData.administrator?.accountStatus ?? 'unknown'}.</p><p>Keep the existing account unchanged. Enter a different email address for the person who should become this organisation&apos;s designated System Admin.</p><label className="block"><span className="mb-1 block font-medium">Corrected System Admin email</span><input type="email" value={correctedEmail} onChange={e=>{setCorrectedEmail(e.target.value);setReviewConfirmed(false);}} placeholder="name@example.com" className="w-full rounded-lg border border-slate-300 px-3 py-2"/></label><label className="flex items-start gap-2"><input type="checkbox" checked={reviewConfirmed} onChange={e=>setReviewConfirmed(e.target.checked)} className="mt-1"/><span>I verified the correct designated administrator and confirm this replacement email with the organisation.</span></label></>}</section>}
              {reviewStep===4 && <section className="mt-5 space-y-3 text-sm"><h3 className="font-semibold">4. Confirm resolution</h3><p>BallotBox will record this decision in the application audit history.</p><p><b>Application:</b> {reviewData.application.reference}</p>{reviewData.administrator?.role==='system_admin' && reviewData.administrator.isActive ? <p><b>Existing account to reuse:</b> {reviewData.administrator.email}</p> : <><p><b>Existing conflicting account:</b> {reviewData.administrator?.email}</p><p><b>New designated System Admin email:</b> {correctedEmail}</p></>}<p className="rounded-lg bg-slate-50 p-3">The existing account, credentials and organisation assignments will not be modified. Approval will rerun the duplicate check before provisioning.</p>{reviewError && <p role="alert" className="text-red-700">{reviewError}</p>}</section>}
              <div className="mt-6 flex justify-between gap-2"><button type="button" className="btn btn-secondary" disabled={reviewStep===1||reviewSaving} onClick={()=>setReviewStep(s=>s-1)}>Back</button>{reviewStep<4 ? <button type="button" className="btn btn-primary" disabled={reviewStep===2&&!reviewData.administrator} onClick={()=>setReviewStep(s=>s+1)}>Continue</button> : <button type="button" className="btn btn-primary" disabled={!reviewConfirmed||reviewSaving||!reviewData.administrator||(reviewData.administrator.role==='system_admin'&&reviewData.administrator.isActive ? false : !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(correctedEmail.trim()))} onClick={()=>{if(reviewData.administrator?.role==='system_admin'&&reviewData.administrator.isActive) confirmDuplicateResolution(); else saveCorrectedAdminEmail();}}>{reviewSaving?'Recording decision…':reviewData.administrator?.role==='system_admin'&&reviewData.administrator.isActive?'Confirm reuse':'Save corrected email'}</button>}</div>
            </>}
          </div>
        </div>
      )}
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
                      {duplicateAdminEmail && <button type="button" onClick={openDuplicateReview} className="btn btn-primary btn-sm">Review and resolve duplicate</button>}
                      <Link href="/admin/organisations" className="btn btn-secondary btn-sm">Open organisation directory</Link>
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
