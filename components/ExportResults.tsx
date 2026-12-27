'use client';

import { useState } from 'react';
import { CopyButton } from './CopyButton';
import { ErrorMessage } from './ErrorMessage';
import { HelpTip } from './HelpTip';

type ExportFailure = {
  title?: string;
  message: string;
  nextStep?: string;
  whereToGo?: string;
  contact?: string;
  referenceId?: string;
  severity?: 'error' | 'warning' | 'info';
  operationMayHaveChanged?: boolean;
};

function exportFailure(payload: unknown, status: number): ExportFailure {
  const value = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const fallback = status === 401
    ? {
        title: 'Sign in again',
        message: 'Your administrator session is no longer valid.',
        nextStep: 'Sign in again, then return to this election’s Results page.',
        whereToGo: 'Administrator sign-in → Election → Results.',
        contact: 'Contact the organisation System Admin if you cannot sign in.',
      }
    : status === 404
      ? {
          title: 'Election unavailable',
          message: 'This election could not be found or is no longer available to your account.',
          nextStep: 'Return to the election list and confirm that the election is still assigned to your account.',
          whereToGo: 'Election list → open the affected election → Results.',
          contact: 'Contact the organisation System Admin to confirm your election assignment.',
        }
      : status === 429
        ? {
            title: 'Please wait before exporting again',
            message: 'Too many export requests were made in a short time.',
            nextStep: 'Wait one minute, then try the export again.',
            whereToGo: 'Election → Results → Export results.',
            contact: 'Contact the BallotBox Administrator if the limit continues to block normal use.',
          }
        : {
            title: 'Results export could not be completed',
            message: 'The browser could not complete the export request.',
            nextStep: 'Check your connection and confirm whether a file was downloaded before trying again.',
            whereToGo: 'Election → Results → Export results.',
            contact: 'Contact the assigned Election Manager or BallotBox Administrator if the problem continues.',
          };
  return {
    title: typeof value.title === 'string' ? value.title : fallback.title,
    message: typeof value.error === 'string' ? value.error : fallback.message,
    nextStep: typeof value.nextStep === 'string' ? value.nextStep : fallback.nextStep,
    whereToGo: typeof value.whereToGo === 'string' ? value.whereToGo : fallback.whereToGo,
    contact: typeof value.contact === 'string' ? value.contact : fallback.contact,
    referenceId: typeof value.referenceId === 'string' ? value.referenceId : undefined,
    severity: value.severity === 'info' || value.severity === 'warning' ? value.severity : 'error',
    operationMayHaveChanged: typeof value.operationMayHaveChanged === 'boolean' ? value.operationMayHaveChanged : false,
  };
}

/** Downloads the results CSV or PDF and shows actionable export errors. */
export function ExportResults({ electionId, layout }: { electionId: string; layout: 'photos' | 'compact' }) {
  const [hash, setHash] = useState<string | null>(null);
  const [failure, setFailure] = useState<ExportFailure | null>(null);
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);

  async function run(format: 'csv' | 'pdf') {
    setBusy(format);
    setFailure(null);
    if (format === 'csv') setHash(null);
    try {
      const endpoint = format === 'csv'
        ? '/api/admin/elections/' + electionId + '/export'
        : '/api/admin/elections/' + electionId + '/results-pdf?layout=' + layout;
      const res = await fetch(endpoint, { cache: 'no-store' });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        setFailure(exportFailure(payload, res.status));
        return;
      }
      const blob = format === 'csv'
        ? new Blob([await res.text()], { type: 'text/csv; charset=utf-8' })
        : await res.blob();
      if (format === 'csv') setHash(res.headers.get('X-Content-SHA256'));
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = format === 'csv'
        ? 'results-' + electionId + '.csv'
        : 'results-' + electionId + '-' + layout + '.pdf';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      setFailure(exportFailure(null, 0));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card">
      <div className="flex items-center gap-2"><h2 className="font-bold text-slate-900">Export results</h2><HelpTip label="Results exports">The CSV keeps original election and published runoff tallies in separately labelled rounds; its SHA-256 verifies the exact downloaded file. The PDF includes turnout, original-election integrity reconciliation, runoff results, and the versioned results-payload hash. The selected PDF layout controls whether candidate photos are included; it does not change the CSV.</HelpTip></div>
      <p className="hint mb-3">
        The CSV checksum is stored in the audit log. Original election and published runoff rows stay separate. The PDF includes the same round separation, an original-election integrity check, and a results-payload hash.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary" onClick={() => run('csv')} disabled={busy !== null}>
          {busy === 'csv' ? 'Exporting CSV…' : 'Download CSV'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => run('pdf')} disabled={busy !== null}>
          {busy === 'pdf' ? 'Exporting PDF…' : 'Download PDF'}
        </button>
      </div>
      {hash && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="min-w-0 flex-1">
            <span className="block text-xs font-medium text-slate-500">SHA-256 Checksum</span>
            <code className="block truncate text-xs text-slate-800">{hash}</code>
          </div>
          <CopyButton value={hash} label="Copy hash" />
        </div>
      )}
      {failure && (
        <div className="mt-3">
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
        </div>
      )}
    </div>
  );
}
