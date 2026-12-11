import Link from 'next/link';
import type { DraftStepNumber, DraftStepSummary } from '@/lib/election-setup';

export function DraftStepProgress({
  base,
  step,
  steps,
}: {
  base: string;
  step: DraftStepNumber;
  steps: DraftStepSummary[];
}) {
  return (
    <nav aria-label="Election setup steps" className="rounded-surface border border-slate-200 bg-white p-2 sm:p-3">
      <ol className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        {steps.map((item) => {
          const active = item.step === step;
          const complete = item.status === 'complete';
          const tooltipId = `draft-step-tip-${item.step}`;
          return (
            <li key={item.step} className={item.step === 5 ? 'col-span-2 lg:col-span-1' : ''}>
              <Link
                href={`${base}?step=${item.step}`}
                aria-current={active ? 'step' : undefined}
                aria-describedby={tooltipId}
                className={`draft-step-link relative flex min-w-0 items-center gap-2 rounded-control border px-2.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 ${
                  active
                    ? 'border-indigo-600 bg-indigo-50'
                    : 'border-transparent bg-transparent hover:bg-slate-50'
                }`}
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  active
                    ? 'bg-indigo-700 text-white'
                    : complete
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-600'
                }`} aria-hidden="true">
                  {complete ? '✓' : item.step}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-slate-900">{item.label}</span>
                  <span className={`block truncate text-[11px] ${complete ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {item.statusCopy}
                  </span>
                </span>
                <span
                  id={tooltipId}
                  role="tooltip"
                  className="draft-step-tooltip pointer-events-none absolute left-0 top-full z-30 mt-2 w-64 rounded-control border border-slate-200 bg-slate-900 px-3 py-2 text-xs font-normal leading-relaxed text-white shadow-lg"
                >
                  {item.tooltip}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
