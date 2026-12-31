'use client';

import { useEffect, useState } from 'react';
import { ErrorMessage } from './ErrorMessage';
import { HelpTip } from './HelpTip';

type Summary = { sent: number; failed: number; unknown?: number; retried: number; fellBack: number; quotaHit: string[]; pending?: number };
type DeliveryFailure = {
  title?: string;
  message: string;
  nextStep?: string;
  whereToGo?: string;
  contact?: string;
  referenceId?: string;
  severity?: 'error' | 'warning' | 'info';
  operationMayHaveChanged?: boolean;
};

const UNKNOWN_FAILURE: DeliveryFailure = {
  title: 'Delivery status could not be confirmed',
  message: 'The system could not confirm whether the latest message batch completed.',
  nextStep: 'Do not start a separate resend yet. Refresh the invitation list and check the current delivery statuses before taking further action.',
  whereToGo: 'Election → Invitations → invitation status and delivery history.',
  contact: 'Contact the organisation System Admin or BallotBox Administrator if the queue remains stuck.',
  severity: 'warning',
  operationMayHaveChanged: true,
};

function failureFromPayload(payload: unknown, status: number): DeliveryFailure {
  const value = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const message = typeof value.error === 'string' ? value.error : status === 401
    ? 'Your administrator session is no longer valid.'
    : status === 404
      ? 'This election could not be found or is no longer available to your account.'
      : UNKNOWN_FAILURE.message;
  return {
    title: typeof value.title === 'string' ? value.title : status === 401 ? 'Sign in again' : status === 404 ? 'Election unavailable' : UNKNOWN_FAILURE.title,
    message,
    nextStep: typeof value.nextStep === 'string' ? value.nextStep : status === 401
      ? 'Sign in again, then reopen this election’s Invitations page.'
      : status === 404
        ? 'Return to the election list and confirm that the election is still assigned to your account.'
        : UNKNOWN_FAILURE.nextStep,
    whereToGo: typeof value.whereToGo === 'string' ? value.whereToGo : UNKNOWN_FAILURE.whereToGo,
    contact: typeof value.contact === 'string' ? value.contact : UNKNOWN_FAILURE.contact,
    referenceId: typeof value.referenceId === 'string' ? value.referenceId : undefined,
    severity: value.severity === 'info' || value.severity === 'warning' ? value.severity : 'error',
    operationMayHaveChanged: typeof value.operationMayHaveChanged === 'boolean' ? value.operationMayHaveChanged : status >= 500,
  };
}

/**
 * Keeps draining the outbox while this panel is open (Hobby-safe: no frequent cron needed).
 * Stops when nothing is queued. Daily-limit hits are shown, not retried in a loop.
 */
export function SendingPanel({ electionId, queued, lifecycleOnly = false }: { electionId: string; queued: number; lifecycleOnly?: boolean }) {
  const [last, setLast] = useState<Summary | null>(null);
  const [remaining, setRemaining] = useState(queued);
  const [paused, setPaused] = useState(false);
  const [failure, setFailure] = useState<DeliveryFailure | null>(null);

  useEffect(() => {
    if (paused || remaining <= 0) return;
    let stop = false;
    async function tick() {
      try {
        const res = await fetch('/api/admin/outbox/drain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ electionId, lifecycleOnly }),
        });
        if (stop) return;
        if (!res.ok) {
          const payload = await res.json().catch(() => null);
          setFailure(failureFromPayload(payload, res.status));
          setPaused(true);
          return;
        }
        const s = await res.json() as Summary;
        if (stop) return;
        setFailure(null);
        setLast(s);
        setRemaining(typeof s.pending === 'number' ? s.pending : (r) => Math.max(0, r - s.sent));
        if (s.quotaHit.length) setPaused(true); // daily limit: resumes tomorrow
      } catch {
        if (stop) return;
        setFailure(UNKNOWN_FAILURE);
        setPaused(true);
      }
    }
    const t = setInterval(tick, 60_000);
    void tick();
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [electionId, lifecycleOnly, paused, remaining]);

  if (queued <= 0 && !last && !failure) return null;
  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status">
          {remaining > 0 && !paused ? `${lifecycleOnly ? 'Sending election update emails' : 'Sending'}… about ${remaining} left. Keep this page open; a batch goes out every minute.` : paused && !failure ? 'Paused: the daily sending limit was reached. Sending resumes tomorrow (or raise the budget).' : !failure && (last?.unknown ?? 0) > 0 ? 'Queue processing stopped with delivery outcomes that need manual provider-log verification.' : !failure ? 'All queued messages have been processed.' : 'Automatic message processing is paused until the status can be checked again.'}
        </p>
        <HelpTip label="Automatic message delivery">While this panel is open, BallotBox processes queued messages in small batches about once a minute. A daily channel limit pauses delivery until the next day. If a status check fails, inspect the voter statuses before manually resending anything.</HelpTip>
      </div>
      {last && <p className="mt-1 text-indigo-900">Last batch: {last.sent} sent, {last.retried} retrying, {last.fellBack} fell back, {last.failed} failed, {last.unknown ?? 0} need delivery verification.</p>}
      {last && (last.unknown ?? 0) > 0 && <p role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">Some messages have an unknown delivery outcome. Check the relevant provider logs before attempting any resend. These messages are quarantined and will not be retried automatically.</p>}
      {failure && (
        <div className="mt-3 space-y-2">
          <ErrorMessage
            message={failure.message}
            title={failure.title}
            nextStep={failure.nextStep}
            whereToGo={failure.whereToGo}
            contact={failure.contact}
            referenceId={failure.referenceId}
            severity={failure.severity}
            operationMayHaveChanged={failure.operationMayHaveChanged}
          />
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFailure(null); setPaused(false); }}>
            Retry status check
          </button>
        </div>
      )}
    </div>
  );
}
