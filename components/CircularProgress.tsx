export function CircularProgress({ percentage, label }: { percentage: number | null; label: string }) {
  const value = percentage === null ? null : Math.max(0, Math.min(100, Math.round(percentage)));
  const circumference = 2 * Math.PI * 19;
  const offset = value === null ? circumference * 0.72 : circumference * (1 - value / 100);

  return (
    <div className="flex items-center gap-3" aria-live="polite">
      <div className="relative h-12 w-12 shrink-0">
        <svg viewBox="0 0 48 48" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" strokeWidth="4" className="text-slate-200" />
          <circle
            cx="24"
            cy="24"
            r="19"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className={`text-indigo-700 transition-[stroke-dashoffset] duration-200 ease-out ${value === null ? 'animate-spin' : ''} motion-reduce:animate-none motion-reduce:transition-none`}
          />
        </svg>
        <span className="absolute inset-0 grid place-items-center text-[0.65rem] font-bold tabular-nums text-slate-800" aria-hidden="true">
          {value === null ? '…' : `${value}%`}
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-800">{label}</p>
        <p
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={value ?? undefined}
          aria-valuetext={value === null ? 'Preparing upload' : `${value}% uploaded`}
          className="text-xs tabular-nums text-slate-600"
        >
          {value === null ? 'Preparing file…' : `Uploading · ${value}%`}
        </p>
      </div>
    </div>
  );
}
