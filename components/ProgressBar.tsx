export function ProgressBar({ percentage, label }: { percentage: number | null; label: string }) {
  const value = percentage === null ? null : Math.max(0, Math.min(100, Math.round(percentage)));
  return <div className="space-y-1.5" aria-live="polite">
    <div className="flex items-center justify-between gap-3 text-xs text-slate-700"><span>{label}</span><span className="font-semibold tabular-nums">{value === null ? 'In progress' : `${value}%`}</span></div>
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined} aria-valuetext={value === null ? 'In progress' : `${value}%`} className="h-2.5 overflow-hidden rounded-full bg-slate-200">
      <div className={`h-full rounded-full bg-indigo-700 transition-[width] duration-200 ${value === null ? 'w-full animate-pulse' : ''}`} style={value === null ? undefined : { width: `${value}%` }} />
    </div>
  </div>;
}
