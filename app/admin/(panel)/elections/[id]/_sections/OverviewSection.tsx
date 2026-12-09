import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { ElectionCloneForm } from '@/components/ElectionCloneForm';
import { ElectionCountdown } from '@/components/ElectionCountdown';
import { ElectionScheduleFields } from '@/components/ElectionScheduleFields';
import { HelpTip } from '@/components/HelpTip';
import { LocalTime } from '@/components/LocalTime';
import { SendingPanel } from '@/components/SendingPanel';
import { StatusBadge } from '@/components/StatusBadge';
import {
  cloneElectionTemplate,
  closeElection,
  publishElection,
  rescheduleBeforeOpenElection,
  rescheduleNoVoteElection,
  returnElectionToDraft,
} from '@/lib/actions/elections';
import type { Election } from '@/lib/db/schema';
import { formatInTimeZone } from '@/lib/timezone';
import { LifecycleHistoryCard, type LifecycleEventRow } from './ReviewAndLaunchSection';

const LIFECYCLE = [
  { key: 'draft', label: 'Draft' },
  { key: 'open', label: 'Open' },
  { key: 'closed', label: 'Closed' },
  { key: 'published', label: 'Published' },
] as const;

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export function OverviewSection({
  election,
  superAdmin,
  serverNow,
  stats,
  pendingLifecycleEmails,
  lifecycleHistory,
}: {
  election: Election;
  superAdmin: boolean;
  serverNow: Date;
  stats: {
    eligibleVoters: number;
    participated: number;
    originalBallots: number;
    optionsCount: number;
  };
  pendingLifecycleEmails: number;
  lifecycleHistory: LifecycleEventRow[];
}) {
  const id = election.id;
  const open = election.status === 'open';
  const turnout = stats.eligibleVoters
    ? Math.round((stats.participated / stats.eligibleVoters) * 100)
    : 0;

  return (
    <div className="space-y-6">
      {pendingLifecycleEmails > 0 && (
        <SendingPanel electionId={id} queued={pendingLifecycleEmails} lifecycleOnly />
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card !p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {election.type === 'candidate' ? 'Candidates' : 'Options'}
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{stats.optionsCount}</p>
        </div>
        <div className="card !p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Eligible voters</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{stats.eligibleVoters}</p>
        </div>
        <div className="card !p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Participated</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-indigo-700">{stats.participated}</p>
        </div>
        <div className="card !p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Turnout</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{turnout}%</p>
        </div>
      </div>

      <section id="status" className="card scroll-mt-24">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="text-lg font-bold">Election status &amp; schedule</h2>
          <HelpTip label="Election lifecycle">
            Voting runs automatically during the scheduled window. Closing ends voting; publishing finalizes results according to the public-results setting.
          </HelpTip>
        </div>
        <ol className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Election lifecycle">
          {LIFECYCLE.map((step) => (
            <li
              key={step.key}
              aria-current={step.key === election.status ? 'step' : undefined}
              className={`rounded-control border px-3 py-2 text-sm font-semibold ${
                step.key === election.status
                  ? 'border-indigo-700 bg-indigo-50 text-indigo-950'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              <StatusBadge value={step.key} />
            </li>
          ))}
        </ol>

        <div className="mb-4 rounded-control border border-slate-200 bg-slate-50/70 p-3.5 text-sm text-slate-700">
          <p>
            <strong>Voting window:</strong> {formatInTimeZone(election.opensAt, election.timezone)} –{' '}
            {formatInTimeZone(election.closesAt, election.timezone)} ({election.timezone})
          </p>
          <ElectionCountdown
            className="mt-2"
            opensAt={election.opensAt.toISOString()}
            closesAt={election.closesAt.toISOString()}
            status={election.status}
            serverNow={serverNow.toISOString()}
            timezone={election.timezone}
          />
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          <Link href={`/admin/elections/${id}/results`} className="btn btn-secondary btn-sm">
            View results
          </Link>
          <Link href={`/admin/elections/${id}/invitations`} className="btn btn-secondary btn-sm">
            Manage delivery
          </Link>
          <Link href={`/admin/elections/${id}/settings`} className="btn btn-secondary btn-sm">
            View settings
          </Link>
          {election.votingLocation === 'venue_only' && open && (
            <Link href={`/admin/elections/${id}/venue-screen`} className="btn btn-secondary btn-sm">
              Open venue screen
            </Link>
          )}
        </div>

        {open && (
          <>
            <p className="mb-3 text-sm text-slate-700">
              Voting follows the opening and closing times. It closes automatically; results stay hidden from the public until a super admin closes and publishes.
            </p>
            {superAdmin && (
              <ActionForm
                action={closeElection.bind(null, id)}
                submitLabel="Close voting now"
                submitClass="btn btn-danger w-full sm:w-auto"
                confirm="Close voting now? This cannot be undone."
              />
            )}
          </>
        )}

        {open &&
          election.opensAt > serverNow &&
          stats.originalBallots === 0 &&
          stats.participated === 0 && (
            <div className="mt-5 border-t border-slate-200 pt-4">
              <h3 className="font-semibold">Reschedule before voting opens</h3>
              <p className="mb-3 mt-1 text-sm text-slate-700">
                An Election Manager can change the window while it is still in the future and no voter has participated. Existing voting links remain valid.
              </p>
              <ActionForm
                action={rescheduleBeforeOpenElection.bind(null, id)}
                className="form-stack"
                submitLabel="Save new voting window"
                submitClass="btn btn-secondary w-full sm:w-auto"
                confirm="Update the election window? Voting stays unavailable until the new opening time."
              >
                <ElectionScheduleFields
                  opensAt={iso(election.opensAt)!}
                  closesAt={iso(election.closesAt)!}
                  timezone={election.timezone}
                  mode="reschedule"
                />
                <label className="label" htmlFor="reschedule-preopen-reason">
                  Reason (required)
                </label>
                <textarea
                  id="reschedule-preopen-reason"
                  name="reason"
                  className="input"
                  minLength={10}
                  maxLength={500}
                  required
                  rows={2}
                />
              </ActionForm>
            </div>
          )}

        {superAdmin &&
          open &&
          election.opensAt > serverNow &&
          stats.originalBallots === 0 &&
          stats.participated === 0 && (
            <div className="mt-5 border-t border-slate-200 pt-4">
              <h3 className="font-semibold">Return to draft</h3>
              <p className="mb-3 mt-1 text-sm text-slate-700">
                Available only before the opening time and before anyone submits a ballot. Existing voting links will be invalidated; voter records and PINs remain.
              </p>
              <ActionForm
                action={returnElectionToDraft.bind(null, id)}
                className="form-stack"
                submitLabel="Return election to draft"
                submitClass="btn btn-secondary w-full sm:w-auto"
                confirm="Return this election to draft? Existing voter links will stop working. This cannot be undone."
              >
                <label className="label" htmlFor="return-to-draft-reason">
                  Reason (required)
                </label>
                <textarea
                  id="return-to-draft-reason"
                  name="reason"
                  className="input"
                  minLength={10}
                  maxLength={500}
                  required
                  rows={2}
                />
              </ActionForm>
            </div>
          )}

        {election.status === 'closed' && (
          <>
            <p className="mb-3 text-sm text-slate-700">
              Voting has ended.{' '}
              {superAdmin
                ? 'Publishing makes the results final.'
                : 'The super admin decides when results are published.'}
            </p>
            {superAdmin && (
              <ActionForm
                action={publishElection.bind(null, id)}
                submitLabel="Publish results"
                submitClass="btn btn-primary w-full sm:w-auto"
                confirm="Publish results? This is final and cannot be undone."
              >
                <label className="mb-3 flex min-h-11 items-center gap-3 text-sm">
                  <input type="checkbox" name="resultsPublic" className="h-5 w-5 accent-indigo-700" />
                  Make public results visible to everyone
                </label>
              </ActionForm>
            )}
          </>
        )}

        {election.status === 'closed' && stats.originalBallots === 0 && stats.participated === 0 && (
          <div className="mt-5 border-t border-slate-200 pt-4">
            <h3 className="font-semibold">Reschedule a no-vote election</h3>
            <p className="mb-3 mt-1 text-sm text-slate-700">
              No ballots were submitted in the original election. Choose a new future window to reopen it for the same voter register. Any submitted ballot, including one containing only abstentions, prevents this action.
            </p>
            <ActionForm
              action={rescheduleNoVoteElection.bind(null, id)}
              className="form-stack"
              submitLabel="Reschedule election"
              submitClass="btn btn-primary w-full sm:w-auto"
              confirm="Reopen this closed election on the new schedule? Eligible voters will be able to use their links during the new window."
            >
              <ElectionScheduleFields
                opensAt={iso(election.opensAt)!}
                closesAt={iso(election.closesAt)!}
                timezone={election.timezone}
                mode="reschedule"
              />
              <label className="label" htmlFor="reschedule-no-vote-reason">
                Reason (required)
              </label>
              <textarea
                id="reschedule-no-vote-reason"
                name="reason"
                className="input"
                minLength={10}
                maxLength={500}
                required
                rows={2}
              />
            </ActionForm>
          </div>
        )}

        {election.status === 'published' && (
          <p className="text-sm text-slate-700">
            Results are published and final.{' '}
            {election.resultsPublic && (
              <Link className="font-semibold text-indigo-700 underline" href={`/results/${id}`}>
                Open the public results page
              </Link>
            )}
          </p>
        )}

        {(election.status === 'closed' || election.status === 'published') && (
          <details className="mt-5 border-t border-slate-200 pt-4">
            <summary className="cursor-pointer font-semibold text-indigo-900">
              Use this election as a template (clone into a new draft)
            </summary>
            <p className="mb-3 mt-1 text-sm text-slate-700">
              Use this closed or published election as a read-only configuration source. The new election is independent and starts as a Draft.
            </p>
            <dl className="mb-4 grid gap-x-4 gap-y-2 rounded-control bg-slate-50 p-3 text-sm sm:grid-cols-[9rem_1fr]">
              <dt className="font-semibold">Source election</dt>
              <dd>{election.title}</dd>
              <dt className="font-semibold">Type and status</dt>
              <dd>
                {election.type === 'candidate' ? 'Candidate election' : 'Poll'} · <StatusBadge value={election.status} />
              </dd>
              <dt className="font-semibold">Original voting window</dt>
              <dd>
                <LocalTime iso={election.opensAt.toISOString()} /> – <LocalTime iso={election.closesAt.toISOString()} /> ({election.timezone})
              </dd>
              <dt className="font-semibold">Election ID</dt>
              <dd className="break-all font-mono text-xs">{election.id}</dd>
            </dl>
            <ElectionCloneForm
              action={cloneElectionTemplate.bind(null, id)}
              sourceTitle={election.title}
              sourceNominationsEnabled={election.nominationsEnabled}
              sourceVoterVerificationMethod={election.voterVerificationMethod}
              sourceNominatorVerificationMethod={election.nominatorVerificationMethod}
              sourceContestantVerificationMethod={election.contestantVerificationMethod}
              sourceContestantEligibility={election.contestantEligibility}
              sourceSharedMembershipIdsEnabled={election.sharedMembershipIdsEnabled}
            />
          </details>
        )}
      </section>

      <LifecycleHistoryCard events={lifecycleHistory} timezone={election.timezone} />
    </div>
  );
}
