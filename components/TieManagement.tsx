import { ActionForm } from './ActionForm';
import { DateTimeField } from './DateTimeField';
import { LocalTime } from './LocalTime';
import { ElectionCountdown } from './ElectionCountdown';
import { approveRunoff, cancelRunoff, closeRunoff, publishTieResolution, resolveTie, rescheduleRunoff, scheduleRunoff } from '@/lib/actions/ties';
import { computeRunoffResult } from '@/lib/runoff-results';
import { RunoffInvitationShares } from './RunoffInvitationShares';
import type { ElectionResults } from '@/lib/results';
import type { Election, RunoffRound, TieResolution } from '@/lib/db/schema';

export async function TieManagement({ election, results, resolutions, rounds }: {
  election: Election; results: ElectionResults; resolutions: TieResolution[]; rounds: RunoffRound[];
}) {
  if (election.type !== 'candidate') return null;
  const ties = results.positions.filter((position) => position.tie);
  if (!ties.length && !resolutions.length) return null;
  const resolutionByPosition = new Map(resolutions.map((row) => [row.position, row]));
  const roundResults = new Map(await Promise.all(rounds.map(async (round) => [round.id, await computeRunoffResult(round.id)] as const)));
  return <section className="space-y-4" aria-labelledby="tie-management-heading">
    <h2 id="tie-management-heading" className="text-lg font-bold">Tie resolution</h2>
    <p className="text-sm text-slate-700">Election Managers can schedule a runoff, record an authorised rule-based outcome, or declare a position vacant. Other positions can be finalised independently.</p>
    {ties.map((position) => {
      const resolution = resolutionByPosition.get(position.position ?? '');
      const seats = position.seats ?? 1;
      const cutoff = [...position.options].map((option) => option.votes).sort((a, b) => b - a)[Math.min(seats, position.options.length) - 1] ?? 0;
      const tiedOptions = position.options.filter((option) => option.votes === cutoff && cutoff > 0);
      const fixed = position.options.filter((option) => option.votes > cutoff);
      const remainingSeats = Math.max(1, seats - fixed.length);
      const positionRounds = rounds.filter((round) => round.tieResolutionId === resolution?.id);
      const activeRound = positionRounds.some((round) => round.status === 'scheduled' || round.status === 'open');
      const lastRound = positionRounds[positionRounds.length - 1];
      const lastResult = lastRound ? roundResults.get(lastRound.id) : null;
      const currentStatus = resolution?.status === 'resolved' ? 'Outcome approved' : resolution?.status === 'vacant' ? 'Declared vacant' : resolution?.status === 'unresolved' ? 'Unresolved' : lastRound?.status === 'closed' && lastResult?.noResult ? 'Runoff had no result; unresolved' : lastRound?.status === 'closed' && lastResult?.tied ? 'Runoff also tied; choose the next round’s eligibility' : positionRounds.length ? `Runoff round ${lastRound?.roundNumber} scheduled or awaiting review` : 'Resolution pending';
      return <article key={position.position ?? 'poll'} className="card space-y-4">
        <div><h3 className="text-base font-bold">{position.position ?? 'Unassigned candidate position'}</h3><p className="text-sm text-slate-700">{position.totalBallots} ballots · {position.seats ?? 1} seat(s) · {currentStatus}</p>
          {resolution?.reason && <p className="mt-1 text-sm text-slate-600">Recorded: {resolution.reason}</p>}
        {resolution && ['resolved', 'vacant'].includes(resolution.status) && !resolution.publishedAt && <ActionForm action={publishTieResolution.bind(null, election.id, resolution.id)} submitLabel="Publish position outcome" submitClass="btn btn-primary btn-sm" confirm="Publish this approved position outcome? It will appear on public results when those results are enabled." />}
        </div>
        {fixed.length > 0 && <p className="text-sm text-slate-700">Already above the cutoff: {fixed.map((option) => option.label).join(', ')}</p>}
        {positionRounds.map((round) => {
          const result = roundResults.get(round.id);
          const now = new Date();
          const roundStatus = round.status === 'scheduled' ? now < round.opensAt ? 'Scheduled' : now < round.closesAt ? 'Open' : 'Voting ended · close to review' : round.status;
          return <div key={round.id} className="rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Runoff round {round.roundNumber}</h4><div className="flex flex-wrap gap-2">{round.status !== 'cancelled' && <a className="btn btn-secondary btn-sm" href={`/api/admin/elections/${election.id}/runoffs/${round.id}/export`}>Download voter links CSV</a>}<a className="btn btn-secondary btn-sm" href={`/api/admin/elections/${election.id}/runoffs/${round.id}/results`}>Download result CSV</a></div></div>
            <p className="mt-1 text-sm text-slate-700">{round.eligibility === 'all_voters' ? 'All voters on original register' : 'Original-election non-voters'} · {round.eligibleVoterCount} eligible · {result?.participation ?? 0} voted</p>
            {round.status !== 'cancelled' && <RunoffInvitationShares electionId={election.id} roundId={round.id} roundNumber={round.roundNumber} />}
            <p className="text-sm text-slate-700"><LocalTime iso={round.opensAt.toISOString()} /> – <LocalTime iso={round.closesAt.toISOString()} /> · {roundStatus}</p>
            {round.status === 'scheduled' && <ElectionCountdown opensAt={round.opensAt.toISOString()} closesAt={round.closesAt.toISOString()} status="scheduled" />}
            {result && <><ul className="mt-2 space-y-1 text-sm">{result.options.map((option) => <li key={option.id} className="flex justify-between gap-3"><span>{option.label}</span><strong>{option.votes} vote(s)</strong></li>)}</ul><p className="mt-1 text-xs text-slate-600">{result.abstentions} abstention(s)</p></>}
            {round.status === 'closed' && result && <p className="mt-1 text-sm font-medium">{result.noResult ? 'No result in this round.' : result.tied ? 'This round is tied; schedule another round with a fresh eligibility choice.' : `Provisional outcome: ${result.winners.map((w) => w.label).join(', ')}`}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {(round.status === 'scheduled' || round.status === 'open') && <ActionForm action={closeRunoff.bind(null, election.id, round.id)} submitLabel="Close runoff voting" submitClass="btn btn-secondary btn-sm" confirm="Close this runoff? Voters will no longer be able to cast a ballot." />}
              {round.status === 'scheduled' && <>
                <ActionForm action={rescheduleRunoff.bind(null, election.id, round.id)} className="space-y-3 rounded-lg border border-slate-200 p-3" submitLabel="Save new schedule" submitClass="btn btn-secondary btn-sm">
                  <DateTimeField name="opensAt" label="New opening time" required defaultValue={round.opensAt.toISOString()} />
                  <DateTimeField name="closesAt" label="New closing time" required defaultValue={round.closesAt.toISOString()} />
                  <label className="block"><span className="label">Reason for change</span><input className="input" name="reason" minLength={10} maxLength={500} required /></label>
                </ActionForm>
                <ActionForm action={cancelRunoff.bind(null, election.id, round.id)} className="space-y-2 rounded-lg border border-red-200 p-3" submitLabel="Cancel runoff" submitClass="btn btn-danger btn-sm" confirm="Cancel this scheduled runoff? Its voter links will stop working.">
                  <label className="block"><span className="label">Reason for cancellation</span><input className="input" name="reason" minLength={10} maxLength={500} required /></label>
                </ActionForm>
              </>}
              {round.status === 'closed' && result && round.id === positionRounds[positionRounds.length - 1]?.id && resolution?.status !== 'resolved' && resolution?.status !== 'vacant' && <ActionForm action={approveRunoff.bind(null, election.id, round.id)} submitLabel="Review and approve outcome" submitClass="btn btn-primary btn-sm"><label className="label" htmlFor={`runoff-reason-${round.id}`}>Review note (optional)</label><input id={`runoff-reason-${round.id}`} name="reason" className="input" maxLength={1000} /></ActionForm>}
            </div>
          </div>;
        })}
        {resolution?.status !== 'resolved' && resolution?.status !== 'vacant' && !activeRound && <div className="grid gap-5 lg:grid-cols-2">
          {(election.status === 'closed' || election.status === 'published') && <ActionForm action={scheduleRunoff.bind(null, election.id, position.position ?? '')} className="space-y-3 rounded-lg border border-slate-200 p-4" submitLabel="Schedule runoff" submitClass="btn btn-primary" confirm="Schedule a separate runoff with only the tied contestants? A voter-link CSV will be available to download.">
            <h4 className="font-semibold">Runoff election</h4>
            <label className="block"><span className="label">Who may vote?</span><select className="input" name="eligibility" defaultValue="original_nonvoters"><option value="original_nonvoters">Eligible voters who did not vote in the original election</option><option value="all_voters">Everyone on the original election voter register</option></select></label>
            <DateTimeField name="opensAt" label="Runoff opens" required />
            <DateTimeField name="closesAt" label="Runoff closes" required />
            <label className="block"><span className="label">Voting instructions (optional)</span><textarea className="input" name="instructions" rows={2} maxLength={1000} /></label>
          </ActionForm>}
          {(election.status === 'closed' || election.status === 'published') && <ActionForm action={resolveTie.bind(null, election.id, position.position ?? '')} className="space-y-3 rounded-lg border border-slate-200 p-4" submitLabel="Record authorised outcome" submitClass="btn btn-secondary" confirm="Record this authorised tie resolution? It will be included in the final position results.">
            <h4 className="font-semibold">Authorised resolution</h4>
            {fixed.length > 0 && <p className="text-sm">Preserved winners above the seat cutoff: {fixed.map((option) => option.label).join(', ')}</p>}
            <fieldset><legend className="label">Select exactly {remainingSeats} tied winner(s)</legend>{tiedOptions.map((option) => <label key={option.optionId} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="winnerOptionIds" value={option.optionId} className="h-5 w-5 accent-indigo-700" />{option.label}</label>)}</fieldset>
            <label className="block"><span className="label">Resolution method</span><select className="input" name="method"><option value="constitution">Constitution or approved rules</option><option value="manual">Authorised manual decision</option><option value="vacant">Declare position vacant</option></select></label>
            <label className="block"><span className="label">Rule or explanation (required)</span><textarea className="input" name="reason" rows={3} minLength={10} maxLength={1000} required /></label>
          </ActionForm>}
        </div>}
      </article>;
    })}
    {resolutions.filter((row) => !ties.some((position) => position.position === row.position)).map((resolution) => <article key={resolution.id} className="card"><h3 className="font-bold">{resolution.position} · {resolution.status}</h3><p className="text-sm">{resolution.reason}</p></article>)}
  </section>;
}
