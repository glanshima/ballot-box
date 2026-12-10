import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { HelpTip } from '@/components/HelpTip';
import { LocalTime } from '@/components/LocalTime';
import { StatusBadge } from '@/components/StatusBadge';
import { deleteElection, launchElection } from '@/lib/actions/elections';
import type { Election } from '@/lib/db/schema';
import type { DraftReadiness, ReadinessState } from '@/lib/election-setup';
import { formatInTimeZone } from '@/lib/timezone';

export type LifecycleEventRow = {
  actor: string;
  action: string;
  meta: unknown;
  createdAt: Date;
};

const EVENT_LABELS: Record<string, string> = {
  'election.create': 'Election created',
  'election.launch': 'Election launched',
  'election.close': 'Voting closed',
  'election.publish': 'Results published',
  'election.update_schedule': 'Schedule updated',
  'election.extend_close': 'Closing time extended',
  'election.return_to_draft': 'Returned to draft',
  'election.reschedule_before_open': 'Rescheduled before opening',
  'election.reschedule_no_votes': 'Rescheduled after no votes',
  'election.clone_template': 'Template copied',
};

const CHECK_BADGE: Record<ReadinessState, { cls: string; text: string }> = {
  complete: { cls: 'bg-stamp-soft text-stamp-ink', text: 'Complete' },
  attention: { cls: 'bg-amber-100 text-amber-950', text: 'Needs attention' },
  blocked: { cls: 'bg-red-100 text-red-900', text: 'Blocked' },
};

export function LifecycleHistoryCard({
  events,
  timezone,
}: {
  events: LifecycleEventRow[];
  timezone: string;
}) {
  return (
    <section className="card" aria-labelledby="lifecycle-history-heading">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="lifecycle-history-heading" className="text-lg font-bold">
          Lifecycle history
        </h2>
        <HelpTip label="Lifecycle history">
          Records key schedule and status changes, including who made them and any reason entered for a recovery action.
        </HelpTip>
      </div>
      {events.length === 0 ? (
        <p className="text-sm text-slate-600">No lifecycle events are recorded yet.</p>
      ) : (
        <ol className="space-y-3">
          {events.map((event, index) => {
            const meta = event.meta && typeof event.meta === 'object' ? (event.meta as Record<string, unknown>) : {};
            return (
              <li
                key={`${event.action}-${event.createdAt.toISOString()}-${index}`}
                className="rounded-control border border-slate-200 p-3 text-sm"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>{EVENT_LABELS[event.action] ?? event.action}</strong>
                  <LocalTime iso={event.createdAt.toISOString()} />
                </div>
                <p className="mt-1 text-slate-600">By {event.actor}</p>
                {typeof meta.reason === 'string' && <p className="mt-1 whitespace-pre-wrap">Reason: {meta.reason}</p>}
                {typeof meta.opensAt === 'string' && typeof meta.closesAt === 'string' && (
                  <p className="mt-1 text-slate-600">
                    New window: {formatInTimeZone(new Date(meta.opensAt), timezone)} –{' '}
                    {formatInTimeZone(new Date(meta.closesAt), timezone)} ({timezone})
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export function ReviewAndLaunchSection({
  election,
  readiness,
  superAdmin,
  lifecycleHistory,
}: {
  election: Election;
  readiness: DraftReadiness;
  superAdmin: boolean;
  lifecycleHistory: LifecycleEventRow[];
}) {
  const base = `/admin/elections/${election.id}`;

  return (
    <div className="space-y-6">
      <section className="card">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold">Pre-launch review</h2>
            <HelpTip label="Pre-launch checklist">
              Launching locks options, voters, and opening time. Every blocked item below must be resolved before the server will launch this election.
            </HelpTip>
          </div>
          <StatusBadge value={readiness.launchReady ? 'ready' : 'pending'} />
        </div>
        <p className="mb-4 text-sm text-slate-600">
          Review every setup requirement below before launching. Items marked <strong>Blocked</strong> prevent launch;{' '}
          <strong>Needs attention</strong> items are non-blocking notices.
        </p>

        <ul className="space-y-2.5">
          {readiness.checklist.map((item) => {
            const badge = CHECK_BADGE[item.status];
            const href = item.anchor ? `${base}?step=${item.step}#${item.anchor}` : `${base}?step=${item.step}`;
            return (
              <li
                key={item.id}
                className="flex flex-col justify-between gap-2 rounded-control border border-slate-200 bg-slate-50/50 p-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}>
                      {badge.text}
                    </span>
                    <p className="text-sm font-bold text-slate-900">{item.title}</p>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.detail}</p>
                </div>
                <Link
                  href={href}
                  className="shrink-0 text-xs font-semibold text-indigo-700 underline hover:text-indigo-900"
                >
                  {item.status === 'complete' ? 'Review →' : 'Fix in Step ' + item.step + ' →'}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section id="status" className="card scroll-mt-24">
        <div className="mb-2 flex items-center gap-2">
          <h2 className="text-lg font-bold">Launch election</h2>
          <HelpTip label="Launch election">
            Launching transitions the election from Draft to Open. Voting becomes available at the scheduled opening time, and you can still extend the closing time while open.
          </HelpTip>
        </div>

        {!readiness.launchReady ? (
          <div className="mb-4 rounded-control border border-red-200 bg-red-50 p-3.5 text-sm text-red-900" role="alert">
            <p className="font-semibold">Launch is currently blocked:</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {readiness.launchProblems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="mb-4 rounded-control border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-950">
            All launch checks passed. Launching locks options, voters, and the opening schedule.
          </p>
        )}

        {readiness.launchReady ? (
          <ActionForm
            action={launchElection.bind(null, election.id)}
            submitLabel="Launch election"
            submitClass="btn btn-primary w-full sm:w-auto"
            confirm="Launch this election? Options, voters and times will be locked."
          />
        ) : (
          <button type="button" disabled className="btn btn-primary w-full cursor-not-allowed opacity-50 sm:w-auto">
            Resolve blockers to launch
          </button>
        )}
      </section>

      <LifecycleHistoryCard events={lifecycleHistory} timezone={election.timezone} />

      {superAdmin && (
        <section id="danger" className="danger-zone scroll-mt-24">
          <h2 className="mb-2 text-lg font-bold text-red-900">Danger zone</h2>
          <p className="mb-3 text-sm text-slate-700">
            Deletes the election, voters, options, nominations, and uploaded images. This cannot be undone.
          </p>
          <ActionForm
            action={deleteElection.bind(null, election.id)}
            className="form-stack"
            submitLabel="Delete election"
            submitClass="btn btn-danger w-full sm:w-auto"
          >
            <label htmlFor="confirmTitle" className="label">
              Type the election title to confirm
            </label>
            <input id="confirmTitle" name="confirmTitle" className="input" autoComplete="off" />
          </ActionForm>
        </section>
      )}
    </div>
  );
}
