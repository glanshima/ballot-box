import { ElectionCountdown } from './ElectionCountdown';
import { LocalTimeWindow } from './LocalTimeWindow';
import { formatInTimeZone } from '@/lib/timezone';

/** Election schedule and viewer-local countdown shown on voter-facing links. */
export function ElectionVotingWindow({ opensAt, closesAt, status, label = 'Voting window', timezone, serverNow }: {
  opensAt: string;
  closesAt: string;
  status: 'draft' | 'open' | 'closed' | 'published' | 'scheduled';
  label?: string;
  timezone?: string;
  serverNow?: string;
}) {
  return <section className="rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-center" aria-label={label}>
    <p className="text-sm text-slate-700">{label}: {timezone ? `${formatInTimeZone(opensAt, timezone)} – ${formatInTimeZone(closesAt, timezone)} (${timezone})` : <LocalTimeWindow opensAt={opensAt} closesAt={closesAt} />}</p>
    <ElectionCountdown className="mt-1" opensAt={opensAt} closesAt={closesAt} status={status} serverNow={serverNow} timezone={timezone} />
  </section>;
}
