import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { CopyButton } from '@/components/CopyButton';
import { DateTimeField } from '@/components/DateTimeField';
import { ElectionBrandingForm } from '@/components/ElectionBrandingForm';
import { PositionsPicker } from '@/components/PositionsPicker';
import { StatusBadge } from '@/components/StatusBadge';
import { saveElectionSection, launchElection, closeElection, publishElection, deleteElection, returnElectionToDraft, rescheduleNoVoteElection, rescheduleBeforeOpenElection, cloneElectionTemplate } from '@/lib/actions/elections';
import { isSuper, requireElectionPage } from '@/lib/authz';
import { appUrl } from '@/lib/env';
import { HelpTip } from '@/components/HelpTip';
import { LocalTime } from '@/components/LocalTime';
import { ElectionCountdown } from '@/components/ElectionCountdown';
import { SendingPanel } from '@/components/SendingPanel';
import { nominationLinkAvailability, nominationLinkUnavailableMessage } from '@/lib/public-link-state';
import { formatInTimeZone } from '@/lib/timezone';
import { ElectionScheduleFields } from '@/components/ElectionScheduleFields';
import { ElectionCloneForm } from '@/components/ElectionCloneForm';
import { getDatabaseNow } from '@/lib/db/server-time';
import { getDb } from '@/lib/db/client';
import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { auditLog, ballots, voters } from '@/lib/db/schema';
import { pendingLifecycleEmailNotices } from '@/lib/messaging/outbox';

export const metadata = { title: 'Election details' };

const LIFECYCLE = [
  { key: 'draft', label: 'Draft' }, { key: 'open', label: 'Open' }, { key: 'closed', label: 'Closed' }, { key: 'published', label: 'Published' },
] as const;
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

function SectionNav({ branding, danger }: { branding: boolean; danger: boolean }) {
  return <nav aria-label="Details sections" className="sticky top-14 z-10 -mx-4 mb-5 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur">
    <div className="tab-scroll">{[
      ['basics', 'Basics'], ['schedule', 'Schedule'], ['nominations', 'Nominations form'], ...(branding ? [['branding', 'Branding']] : []), ...(danger ? [['danger', 'Danger']] : []),
    ].map(([id, label]) => <a key={id} href={`#${id}`} className="tab">{label}</a>)}</div>
  </nav>;
}

export default async function Details({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ section?: string }> }) {
  const { id } = await params;
  const { section = '' } = await searchParams;
  const { user, election } = await requireElectionPage(id);
  const serverNow = await getDatabaseNow();
  const superAdmin = isSuper(user);
  const db = getDb();
  const [ballotRows, participatedRows] = await Promise.all([
    db.select({ n: count() }).from(ballots).where(and(eq(ballots.electionId, id), isNull(ballots.runoffRoundId))),
    db.select({ n: count() }).from(voters).where(and(eq(voters.electionId, id), eq(voters.hasVoted, true))),
  ]);
  const originalBallots = Number(ballotRows[0]?.n ?? 0);
  const recordedParticipation = Number(participatedRows[0]?.n ?? 0);
  const lifecycleHistory = await db.select({ actor: auditLog.actor, action: auditLog.action, meta: auditLog.meta, createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(and(eq(auditLog.electionId, id), inArray(auditLog.action, ['election.create', 'election.launch', 'election.close', 'election.publish', 'election.update_schedule', 'election.extend_close', 'election.return_to_draft', 'election.reschedule_before_open', 'election.reschedule_no_votes', 'election.clone_template'])))
    .orderBy(desc(auditLog.createdAt)).limit(12);
  const draft = election.status === 'draft';
  const open = election.status === 'open';
  const nominateUrl = `${appUrl()}/nominate/${id}`;
  const nominationLinkState = nominationLinkAvailability(election);
  const pendingLifecycleEmails = await pendingLifecycleEmailNotices(id);
  return <div className="space-y-5">
    {pendingLifecycleEmails > 0 && <SendingPanel electionId={id} queued={pendingLifecycleEmails} lifecycleOnly />}
    <SectionNav branding={superAdmin || draft} danger={superAdmin && draft} />

    <section id="status" className="card scroll-mt-36">
      <div className="mb-3 flex items-center gap-2"><h2 className="text-lg font-bold">Election status</h2><HelpTip label="Election lifecycle">Draft elections can be configured. Launch locks setup and opens voting at the scheduled time; closing ends voting, and publishing makes the final results available according to the public-results setting.</HelpTip></div>
      <ol className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Election lifecycle">
        {LIFECYCLE.map((step) => <li key={step.key} aria-current={step.key === election.status ? 'step' : undefined} className={`rounded-control border px-3 py-2 text-sm font-semibold ${step.key === election.status ? 'border-indigo-700 bg-indigo-50 text-indigo-950' : 'border-slate-200 bg-white text-slate-600'}`}><StatusBadge value={step.key} /></li>)}
      </ol>
      {draft && <><p className="mb-3 text-sm text-slate-700">Launching locks options, voters, and the election schedule. You can still extend the closing time.</p><ActionForm action={launchElection.bind(null, id)} submitLabel="Launch election" submitClass="btn btn-primary w-full sm:w-auto" confirm="Launch this election? Options, voters and times will be locked." /></>}
      {open && <><p className="mb-3 text-sm text-slate-700">Voting follows the opening and closing times. It closes automatically; results stay hidden until a super admin closes and publishes.</p>{superAdmin && <ActionForm action={closeElection.bind(null, id)} submitLabel="Close voting now" submitClass="btn btn-danger w-full sm:w-auto" confirm="Close voting now? This cannot be undone." />}</>}
      {open && election.opensAt > serverNow && originalBallots === 0 && recordedParticipation === 0 && <div className="mt-5 border-t border-slate-200 pt-4">
        <h3 className="font-semibold">Reschedule before voting opens</h3>
        <p className="mb-3 mt-1 text-sm text-slate-700">An Election Manager can change the window while it is still in the future and no voter has participated. Existing voting links remain valid.</p>
        <ActionForm action={rescheduleBeforeOpenElection.bind(null, id)} className="form-stack" submitLabel="Save new voting window" submitClass="btn btn-secondary w-full sm:w-auto" confirm="Update the election window? Voting stays unavailable until the new opening time.">
          <ElectionScheduleFields opensAt={iso(election.opensAt)!} closesAt={iso(election.closesAt)!} timezone={election.timezone} mode="reschedule" />
          <label className="label" htmlFor="reschedule-preopen-reason">Reason (required)</label><textarea id="reschedule-preopen-reason" name="reason" className="input" minLength={10} maxLength={500} required rows={2} />
        </ActionForm>
      </div>}
      {superAdmin && open && election.opensAt > serverNow && originalBallots === 0 && recordedParticipation === 0 && <div className="mt-5 border-t border-slate-200 pt-4">
        <h3 className="font-semibold">Return to draft</h3>
        <p className="mb-3 mt-1 text-sm text-slate-700">This is available only before the opening time and before anyone submits a ballot. Existing voting links will be invalidated; voter records and PINs remain.</p>
        <ActionForm action={returnElectionToDraft.bind(null, id)} className="form-stack" submitLabel="Return election to draft" submitClass="btn btn-secondary w-full sm:w-auto" confirm="Return this election to draft? Existing voter links will stop working. This cannot be undone.">
          <label className="label" htmlFor="return-to-draft-reason">Reason (required)</label><textarea id="return-to-draft-reason" name="reason" className="input" minLength={10} maxLength={500} required rows={2} />
        </ActionForm>
      </div>}
      {election.status === 'closed' && <><p className="mb-3 text-sm text-slate-700">Voting has ended. {superAdmin ? 'Publishing makes the results final.' : 'The super admin decides when results are published.'}</p>{superAdmin && <ActionForm action={publishElection.bind(null, id)} submitLabel="Publish results" submitClass="btn btn-primary w-full sm:w-auto" confirm="Publish results? This is final and cannot be undone."><label className="mb-3 flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="resultsPublic" className="h-5 w-5 accent-indigo-700" />Make public results visible to everyone</label></ActionForm>}</>}
      {election.status === 'closed' && originalBallots === 0 && recordedParticipation === 0 && <div className="mt-5 border-t border-slate-200 pt-4">
        <h3 className="font-semibold">Reschedule a no-vote election</h3>
        <p className="mb-3 mt-1 text-sm text-slate-700">No ballots were submitted in the original election. Choose a new future window to reopen it for the same voter register. Any submitted ballot, including one containing only abstentions, prevents this action.</p>
        <ActionForm action={rescheduleNoVoteElection.bind(null, id)} className="form-stack" submitLabel="Reschedule election" submitClass="btn btn-primary w-full sm:w-auto" confirm="Reopen this closed election on the new schedule? Eligible voters will be able to use their links during the new window.">
          <ElectionScheduleFields opensAt={iso(election.opensAt)!} closesAt={iso(election.closesAt)!} timezone={election.timezone} mode="reschedule" />
          <label className="label" htmlFor="reschedule-no-vote-reason">Reason (required)</label><textarea id="reschedule-no-vote-reason" name="reason" className="input" minLength={10} maxLength={500} required rows={2} />
        </ActionForm>
      </div>}
      {election.status === 'published' && <p className="text-sm text-slate-700">Results are published and final. {election.resultsPublic && <Link className="text-indigo-700 underline" href={`/results/${id}`}>Open the public results page</Link>}</p>}
      {(election.status === 'closed' || election.status === 'published') && <details className="mt-5 border-t border-slate-200 pt-4">
        <summary className="cursor-pointer font-semibold">Use this election as a template</summary>
        <p className="mb-3 mt-1 text-sm text-slate-700">Use this closed or published election as a read-only configuration source. The new election is independent and starts as a Draft.</p>
        <dl className="mb-4 grid gap-x-4 gap-y-2 rounded-control bg-slate-50 p-3 text-sm sm:grid-cols-[9rem_1fr]">
          <dt className="font-semibold">Source election</dt><dd>{election.title}</dd>
          <dt className="font-semibold">Type and status</dt><dd>{election.type === 'candidate' ? 'Candidate election' : 'Poll'} · <StatusBadge value={election.status} /></dd>
          <dt className="font-semibold">Original voting window</dt><dd><LocalTime iso={election.opensAt.toISOString()} /> – <LocalTime iso={election.closesAt.toISOString()} /> ({election.timezone})</dd>
          <dt className="font-semibold">Election ID</dt><dd className="break-all font-mono text-xs">{election.id}</dd>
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
      </details>}
    </section>

    <section id="basics" className="card scroll-mt-36">
      <div className="mb-1 flex items-center gap-2"><h2 className="text-lg font-bold">Basics</h2><HelpTip label="Election basics">The title and ballot type identify the election. Candidate elections group options by position; polls present options as choices.</HelpTip></div><p className="mb-4 text-sm text-slate-600">Set the election name and the kind of ballot.</p>
      {draft ? <ActionForm action={saveElectionSection.bind(null, id, 'basics')} className="form-stack" submitLabel="Save basics" submitClass="btn btn-primary w-full sm:w-auto">
        <div><label htmlFor="title" className="label">Election title *</label><input id="title" name="title" className="input" required minLength={3} maxLength={200} defaultValue={election.title} /></div>
        <div><label htmlFor="description" className="label">Description</label><textarea id="description" name="description" className="input" rows={3} maxLength={5000} defaultValue={election.description ?? ''} /></div>
        <div className="grid gap-4 sm:grid-cols-2"><div><label htmlFor="type" className="label">Election type</label><select id="type" name="type" className="input" defaultValue={election.type}><option value="candidate">Candidate election</option><option value="poll">Poll</option></select></div>{election.type === 'candidate' && <label className="flex min-h-12 items-center gap-3 text-sm"><input type="checkbox" name="requireImages" defaultChecked={election.requireImages} className="h-5 w-5 accent-indigo-700" />Require an image for every candidate</label>}</div>
        {election.type === 'candidate' && <PositionsPicker initialPositions={election.nominationPositions} initialSeats={election.positionSeats} />}
        {superAdmin && <label className="flex min-h-12 items-center gap-3 text-sm"><input type="checkbox" name="liveResults" defaultChecked={election.liveResults} className="h-5 w-5 accent-indigo-700" />Allow admins to see live results while voting is open</label>}
      </ActionForm> : <div className="space-y-2 text-sm"><p><strong>Title:</strong> {election.title}</p><p><strong>Type:</strong> {election.type === 'candidate' ? 'Candidate election' : 'Poll'}</p>{election.description && <p className="whitespace-pre-line"><strong>Description:</strong> {election.description}</p>}</div>}
    </section>

    <section id="schedule" className="card scroll-mt-36">
      <div className="mb-1 flex items-center gap-2"><h2 className="text-lg font-bold">Schedule</h2><HelpTip label="Election schedule">Voting opens and closes at the saved times. While voting is open, the closing time can only be extended; other schedule changes are locked.</HelpTip></div><p className="mb-4 text-sm text-slate-600">Schedule times use {election.timezone}.</p>
      {draft ? <ActionForm action={saveElectionSection.bind(null, id, 'schedule')} className="form-stack" submitLabel="Save schedule" submitClass="btn btn-primary w-full sm:w-auto"><ElectionScheduleFields opensAt={iso(election.opensAt)!} closesAt={iso(election.closesAt)!} timezone={election.timezone} /></ActionForm>
        : open ? <ActionForm action={saveElectionSection.bind(null, id, 'schedule')} className="form-stack" submitLabel="Extend closing time" submitClass="btn btn-primary w-full sm:w-auto"><p className="text-sm">Opening time: {formatInTimeZone(election.opensAt, election.timezone)} ({election.timezone})</p><ElectionScheduleFields opensAt={iso(election.opensAt)!} closesAt={iso(election.closesAt)!} timezone={election.timezone} mode="extend" /></ActionForm>
          : <p className="text-sm">Voting ran from {formatInTimeZone(election.opensAt, election.timezone)} to {formatInTimeZone(election.closesAt, election.timezone)} ({election.timezone}).</p>}
      <ElectionCountdown opensAt={election.opensAt.toISOString()} closesAt={election.closesAt.toISOString()} status={election.status} serverNow={serverNow.toISOString()} timezone={election.timezone} />
    </section>

    <section className="card" aria-labelledby="lifecycle-history-heading">
      <div className="mb-3 flex items-center gap-2"><h2 id="lifecycle-history-heading" className="text-lg font-bold">Lifecycle history</h2><HelpTip label="Lifecycle history">This records key schedule and status changes, including who made them and any reason entered for a recovery action.</HelpTip></div>
      {lifecycleHistory.length === 0 ? <p className="text-sm text-slate-600">No lifecycle events are recorded yet.</p> : <ol className="space-y-3">
        {lifecycleHistory.map((event, index) => {
          const meta = event.meta && typeof event.meta === 'object' ? event.meta as Record<string, unknown> : {};
          const label: Record<string, string> = { 'election.create': 'Election created', 'election.launch': 'Election launched', 'election.close': 'Voting closed', 'election.publish': 'Results published', 'election.update_schedule': 'Schedule updated', 'election.extend_close': 'Closing time extended', 'election.return_to_draft': 'Returned to draft', 'election.reschedule_before_open': 'Rescheduled before opening', 'election.reschedule_no_votes': 'Rescheduled after no votes', 'election.clone_template': 'Template copied' };
          return <li key={`${event.action}-${event.createdAt.toISOString()}-${index}`} className="rounded-control border border-slate-200 p-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><strong>{label[event.action] ?? event.action}</strong><LocalTime iso={event.createdAt.toISOString()} /></div>
            <p className="mt-1 text-slate-600">By {event.actor}</p>
            {typeof meta.reason === 'string' && <p className="mt-1 whitespace-pre-wrap">Reason: {meta.reason}</p>}
            {typeof meta.opensAt === 'string' && typeof meta.closesAt === 'string' && <p className="mt-1 text-slate-600">New window: {formatInTimeZone(new Date(meta.opensAt), election.timezone)} – {formatInTimeZone(new Date(meta.closesAt), election.timezone)} ({election.timezone})</p>}
          </li>;
        })}
      </ol>}
    </section>

    <details id="nominations" className="card scroll-mt-36" open={section === 'nominations'}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-lg font-bold">Nominations form <HelpTip label="Nominations form">Candidate nomination settings control who may submit, the eligible positions, nominator limits, evidence requirements, and consent-link expiry. Poll suggestions are reviewed before they become ballot choices.</HelpTip><span className="ml-1 text-sm font-normal text-slate-600">{election.nominationsEnabled ? `Enabled · ${election.nominationPositions.length} position(s)` : 'Disabled'}</span></summary>
      <p className="mb-4 mt-2 text-sm text-slate-600">Configure who can nominate and what appears on the public form.</p>
      {draft ? <ActionForm action={saveElectionSection.bind(null, id, 'nominations')} className="form-stack" submitLabel="Save nominations" submitClass="btn btn-primary w-full sm:w-auto">
        <label className="field-row"><span className="text-sm font-semibold">Accept nominations or poll suggestions</span><input className="h-5 w-5 accent-indigo-700" type="checkbox" name="nominationsEnabled" defaultChecked={election.nominationsEnabled} /></label>
        <input type="hidden" name="timezone" value={election.timezone} /><DateTimeField name="nominationsCloseAt" label="Nominations close (optional)" defaultValue={iso(election.nominationsCloseAt)} timezone={election.timezone} />
         {election.type === 'candidate' && <div><label className="label" htmlFor="nomineeContactRequirement">Candidate contact required</label><select className="input" id="nomineeContactRequirement" name="nomineeContactRequirement" defaultValue={election.nomineeContactRequirement}><option value="email">Email required</option><option value="phone">Phone number required</option><option value="either">Email or phone required</option></select><p className="hint">Candidates may provide both email and phone. This rule applies to self-nominations and member-nominated candidates.</p></div>}
        <div className="grid gap-4 sm:grid-cols-2"><div><label htmlFor="nominationMode" className="label">Who can nominate?</label><select className="input" id="nominationMode" name="nominationMode" defaultValue={election.nominationMode}><option value="self">Aspirants nominate themselves</option><option value="member">Verified members nominate candidates</option></select><p className="hint">Member mode checks eligibility using this election’s voter roll.</p></div><div><label className="label" htmlFor="nominationInstructions">Instructions shown on the form</label><textarea className="input" id="nominationInstructions" name="nominationInstructions" rows={3} maxLength={2000} defaultValue={election.nominationInstructions ?? ''} placeholder="Requirements, fees, deadlines…" /></div></div>
        {election.type === 'candidate' ? <><div className="grid gap-4 sm:grid-cols-3"><div><label className="label" htmlFor="minNominators">Minimum nominators</label><input className="input" id="minNominators" name="minNominators" type="number" min={1} max={10} defaultValue={election.minNominators} /></div><div><label className="label" htmlFor="maxNominators">Maximum nominators</label><input className="input" id="maxNominators" name="maxNominators" type="number" min={1} max={10} defaultValue={election.maxNominators} /></div><div><label className="label" htmlFor="consentHours">Consent link expiry (hours)</label><input className="input" id="consentHours" name="consentHours" type="number" min={1} max={720} defaultValue={election.consentHours} /></div></div><label className="field-row"><span className="text-sm font-semibold">Require proof of nomination-form purchase</span><input type="checkbox" name="requirePurchaseEvidence" defaultChecked={election.requirePurchaseEvidence} className="h-5 w-5 accent-indigo-700" /></label></> : <div><label className="label" htmlFor="maxOptionSuggestions">Maximum poll suggestions</label><input className="input max-w-xs" id="maxOptionSuggestions" name="maxOptionSuggestions" type="number" min={1} max={50} defaultValue={election.maxOptionSuggestions} /></div>}
      </ActionForm> : <p className="text-sm text-slate-700">Nominations are {election.nominationsEnabled ? 'enabled' : 'disabled'}. This election is locked.</p>}
      {election.nominationsEnabled && <div className="mt-5 rounded-surface border border-slate-200 p-4"><h3 className="font-bold">Public {election.type === 'poll' ? 'suggestion' : 'nomination'} link</h3>{nominationLinkState === 'available' ? <div className="mt-2 flex flex-col gap-2 sm:flex-row"><input className="input min-w-0 flex-1" readOnly value={nominateUrl} aria-label="Public nomination link" /><CopyButton value={nominateUrl} label="Copy link" /></div> : <p className="mt-2 text-sm text-amber-900" role="status">{nominationLinkUnavailableMessage(nominationLinkState)}</p>}</div>}
    </details>

    {(superAdmin || draft) && <details id="branding" className="card scroll-mt-36" open={section === 'branding'}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-lg font-bold">Branding <HelpTip label="Election branding">Branding is shown on public nomination and voter pages and included in supported election reports. The selected layout determines whether the page uses a banner, logos, or a letterhead.</HelpTip><span className="ml-1 text-sm font-normal text-slate-600">{election.brandingOrgName || (election.brandingMode === 'none' ? 'Not set' : election.brandingMode)}</span></summary>
      <p className="mb-4 mt-2 text-sm text-slate-600">Brand nomination forms, voter pages, and exported reports.</p><ElectionBrandingForm election={election} />
    </details>}

    {superAdmin && draft && <section id="danger" className="danger-zone scroll-mt-36"><h2 className="mb-2 text-lg font-bold text-red-900">Danger zone</h2><p className="mb-3 text-sm text-slate-700">Deletes the election, voters, options, nominations, and uploaded images. This cannot be undone.</p><ActionForm action={deleteElection.bind(null, id)} className="form-stack" submitLabel="Delete election" submitClass="btn btn-danger w-full sm:w-auto"><label htmlFor="confirmTitle" className="label">Type the election title to confirm</label><input id="confirmTitle" name="confirmTitle" className="input" autoComplete="off" /></ActionForm></section>}
  </div>;
}
