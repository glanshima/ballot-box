import { CopyButton } from '@/components/CopyButton';
import { formatInTimeZone } from '@/lib/timezone';

export function ResultsVerificationStrip({
  status,
  publishedAt,
  timezone,
  hash,
  runoffCount,
}: {
  status: string;
  publishedAt: string | null;
  timezone: string;
  hash: string;
  runoffCount: number;
}) {
  const statusLabel = status === 'published'
    ? 'Official Results Published'
    : status === 'open'
      ? 'Live Results · Provisional'
      : 'Closed · Awaiting Publication';
  const hashLabel = runoffCount > 0 ? 'Results SHA-256 · v2' : 'Results SHA-256 · v1';

  return (
    <section className="my-5 space-y-2 rounded-xl border border-slate-200 bg-white p-3 sm:flex sm:items-start sm:justify-between sm:gap-4 sm:space-y-0 sm:p-4" aria-label="Results verification">
      <div className="min-w-0">
        <p className={`text-sm font-semibold ${status === 'published' ? 'text-emerald-800' : status === 'open' ? 'text-amber-800' : 'text-slate-700'}`}>
          {statusLabel}
        </p>
        {publishedAt
          ? <p className="mt-0.5 text-xs text-slate-600">Published {formatInTimeZone(publishedAt, timezone)} ({timezone})</p>
          : status === 'published'
            ? <p className="mt-0.5 text-xs text-slate-600">Publication timestamp unavailable in audit history.</p>
            : null}
        <p className="mt-2 text-xs font-medium text-slate-500">{hashLabel}</p>
        <code className="block break-all font-mono text-xs leading-relaxed text-slate-800">{hash}</code>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          {runoffCount > 0
            ? 'Hash v2 covers the original election results and the published runoff rounds shown here, with each round kept separate.'
            : 'Hash v1 covers the original election results payload. No published runoff round data is included.'}
        </p>
      </div>
      <CopyButton value={hash} label="Copy results hash" className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50" />
    </section>
  );
}
