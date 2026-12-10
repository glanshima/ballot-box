import type { ElectionResults, PositionResult } from '@/lib/results';
import { rankOptionResults } from '@/lib/result-presentation';
import type { PublishedRunoffPosition, RunoffRoundPresentation } from '@/lib/runoff-results';
import { OptionAvatar } from './OptionAvatar';

function rankOptions(options: PositionResult['options']) {
  return rankOptionResults(options);
}

function AbstentionLine({ abstentions, totalBallots, compact = false }: { abstentions: number; totalBallots: number; compact?: boolean }) {
  if (abstentions === 0) return <p className={compact ? 'text-xs text-slate-600' : 'mt-2 text-sm text-slate-600'}>Abstentions: 0</p>;
  const percent = totalBallots === 0 ? 0 : Math.round((abstentions / totalBallots) * 1000) / 10;
  return <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
    <span>Abstentions</span><span className="tabular-nums"><strong>{abstentions}</strong> · {percent}%</span>
  </div>;
}

function CandidateRows({
  candidates,
  winnerIds = [],
  winnerLabel = 'Winner',
  runnerUpId,
  tiedAtCutoffIds = [],
}: {
  candidates: { optionId: string; label: string; imageUrl: string | null; votes: number; percent: number; isWinner?: boolean }[];
  winnerIds?: string[];
  winnerLabel?: string;
  runnerUpId?: string;
  tiedAtCutoffIds?: string[];
}) {
  const ranked = [...candidates].sort((a, b) => b.votes - a.votes || a.optionId.localeCompare(b.optionId));
  return <ul className="space-y-2.5">
    {ranked.map((candidate) => {
      const isWinner = winnerIds.includes(candidate.optionId) || candidate.isWinner === true;
      const isRunnerUp = !isWinner && candidate.optionId === runnerUpId;
      return <li key={candidate.optionId} className={`rounded-xl border p-3.5 ${isWinner ? 'border-green-300 bg-green-50' : 'border-slate-200 bg-white'}`}>
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {candidate.imageUrl && <OptionAvatar label={candidate.label} imageUrl={candidate.imageUrl} size="sm" />}
            <div className="min-w-0">
              <span className="block truncate font-semibold text-slate-900">{candidate.label}</span>
              {isWinner && <span className="mt-1 inline-flex min-h-6 items-center rounded-full bg-green-100 px-2.5 text-xs font-semibold text-green-800">{winnerLabel}</span>}
              {isRunnerUp && <span className="mt-1 inline-flex min-h-6 items-center rounded-full bg-slate-100 px-2.5 text-xs font-semibold text-slate-700">Runner-up</span>}
              {!isWinner && !isRunnerUp && tiedAtCutoffIds.includes(candidate.optionId) && <span className="mt-1 inline-flex min-h-6 items-center rounded-full bg-amber-100 px-2.5 text-xs font-semibold text-amber-950">Tied at seat cutoff</span>}
            </div>
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <span className="text-base font-bold text-slate-900">{candidate.percent}%</span>
            <span className="ml-1.5 text-xs text-slate-600">({candidate.votes})</span>
          </div>
        </div>
        <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${candidate.label}: ${candidate.percent} percent (${candidate.votes} votes)`}>
          <div className={`h-full rounded-full ${isWinner ? 'bg-green-600' : 'bg-blue-600'}`} style={{ width: `${Math.max(0, Math.min(100, candidate.percent))}%` }} />
        </div>
      </li>;
    })}
  </ul>;
}

function RoundBreakdown({ round, label, winnerIds = [] }: { round: RunoffRoundPresentation; label: string; winnerIds?: string[] }) {
  return <section className="mt-3 rounded-lg border border-slate-200 p-3" aria-label={label}>
    <div className="flex flex-wrap items-baseline justify-between gap-1">
      <h3 className="text-sm font-semibold text-slate-900">{label}</h3>
      <p className="text-xs text-slate-600">{round.totalBallots} ballot{round.totalBallots === 1 ? '' : 's'} · {round.participation} of {round.eligibleVoters} eligible voters participated</p>
    </div>
    <div className="mt-2 space-y-1.5">
      {round.candidates.map((candidate) => <div key={candidate.optionId} className="flex justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{candidate.label}{winnerIds.includes(candidate.optionId) ? ' · Winner' : ''}</span>
        <span className="shrink-0 tabular-nums">{candidate.percent}% ({candidate.votes})</span>
      </div>)}
    </div>
    <AbstentionLine abstentions={round.abstentions} totalBallots={round.totalBallots} compact />
  </section>;
}

function roundOneLabel(position: PositionResult) {
  const ranked = rankOptions(position.options);
  return `View Round 1 Breakdown (Tied ${ranked.map((option) => option.votes).join('–')})`;
}

/** Responsive, round-separated results shared by admin and public viewers. */
export function ResultsView({
  results,
  runoffs = [],
  published = false,
  viewer = 'admin',
}: {
  results: ElectionResults;
  runoffs?: PublishedRunoffPosition[];
  published?: boolean;
  viewer?: 'admin' | 'public';
}) {
  const { turnout, positions } = results;
  const runoffByPosition = new Map(runoffs.map((runoff) => [runoff.position, runoff]));
  return <div className="space-y-5">
    <div className="grid min-w-0 grid-cols-3 gap-2 sm:gap-3" aria-label="Election summary">
      <div className="card min-w-0 !p-3 sm:!p-4">
        <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">Turnout Rate</p>
        <p className="mt-1 truncate text-xl font-bold text-indigo-700 tabular-nums sm:text-3xl">{turnout.percent}%</p>
      </div>
      <div className="card min-w-0 !p-3 sm:!p-4">
        <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">Ballots Cast</p>
        <p className="mt-1 truncate text-xl font-bold text-slate-900 tabular-nums sm:text-3xl">{turnout.voted.toLocaleString('en-NG')}</p>
      </div>
      <div className="card min-w-0 !p-3 sm:!p-4">
        <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">Eligible Voters</p>
        <p className="mt-1 truncate text-xl font-bold text-slate-900 tabular-nums sm:text-3xl">{turnout.total.toLocaleString('en-NG')}</p>
      </div>
    </div>

    {positions.map((position, index) => {
      const runoff = runoffByPosition.get(position.position ?? '');
      const decidingRound = runoff?.rounds.at(-1);
      const hasDecidingRunoff = !!runoff && !!decidingRound;
      const seats = position.seats ?? 1;
      const fixedWinners = hasDecidingRunoff
        ? rankOptions(position.options).filter((option) => runoff!.fixedWinnerOptionIds.includes(option.optionId))
        : [];
      const runoffWinnerIds = hasDecidingRunoff
        ? runoff!.winnerOptionIds.filter((id) => !runoff!.fixedWinnerOptionIds.includes(id))
        : [];
      const runnerUpId = hasDecidingRunoff && decidingRound!.candidates.length === 2 && runoffWinnerIds.length === 1
        ? decidingRound!.candidates.find((candidate) => !runoffWinnerIds.includes(candidate.optionId))?.optionId
        : undefined;
      const normalWinnerIds = position.resolution && ['resolved', 'vacant'].includes(position.resolution.status)
        ? position.resolution.winnerOptionIds
        : position.options.filter((option) => option.isWinner).map((option) => option.optionId);
      const unfilledSeats = Math.max(0, seats - normalWinnerIds.length);
      const cutoff = rankOptions(position.options)[Math.min(seats, position.options.length) - 1]?.votes ?? 0;
      const tiedAtCutoffIds = position.tie && cutoff > 0 ? position.options.filter((option) => option.votes === cutoff).map((option) => option.optionId) : [];
      const hasRunoffOutcome = hasDecidingRunoff && position.resolution?.method === 'runoff';

      return <section key={position.position ?? 'poll'} className="card" aria-labelledby={`results-position-${index}`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id={`results-position-${index}`} className="text-lg font-bold text-slate-900">{position.position ?? 'Results'}</h2>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {seats} {seats === 1 ? 'seat' : 'seats'} · {hasDecidingRunoff ? `${decidingRound!.totalBallots} runoff ballot${decidingRound!.totalBallots === 1 ? '' : 's'}` : `${position.totalBallots} ballot${position.totalBallots === 1 ? '' : 's'}`}
          </span>
        </div>

        {hasRunoffOutcome ? <>
          <p className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-950">
            <strong>Decided in Runoff {decidingRound!.roundNumber}</strong> · {decidingRound!.participation} of {decidingRound!.eligibleVoters} eligible voters participated.
          </p>
          {fixedWinners.length > 0 && <p className="mb-3 rounded-lg bg-green-50 px-3.5 py-2.5 text-sm text-green-900">
            <strong>Seats secured in Round 1:</strong> {fixedWinners.map((option) => `${option.label} (${option.votes} votes, ${option.percent}%)`).join(', ')}.
          </p>}
          <CandidateRows candidates={decidingRound!.candidates} winnerIds={runoffWinnerIds} winnerLabel="Winner (Runoff)" runnerUpId={runnerUpId} />
          <AbstentionLine abstentions={decidingRound!.abstentions} totalBallots={decidingRound!.totalBallots} />
          <details className="mt-3 rounded-lg border border-slate-200 px-3">
            <summary className="flex min-h-11 cursor-pointer items-center py-2 text-sm font-semibold text-blue-800 underline decoration-blue-300 underline-offset-2">
              {roundOneLabel(position)}
            </summary>
            <div className="pb-3">
              <div className="rounded-lg border border-slate-200 p-3" aria-label="Original election Round 1 breakdown">
                <p className="text-xs text-slate-600">Round 1 · {position.totalBallots} ballot{position.totalBallots === 1 ? '' : 's'}</p>
                <div className="mt-2 space-y-1.5">
                  {rankOptions(position.options).map((option) => <div key={option.optionId} className="flex justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{option.label}</span><span className="shrink-0 tabular-nums">{option.percent}% ({option.votes})</span>
                  </div>)}
                </div>
                <AbstentionLine abstentions={position.abstentions} totalBallots={position.totalBallots} compact />
              </div>
              {runoff!.rounds.slice(0, -1).map((round) => <RoundBreakdown key={round.roundNumber} round={round} label={`Earlier Runoff ${round.roundNumber}`} />)}
            </div>
          </details>
        </> : <>
          {position.tie && (!position.resolution || !['resolved', 'vacant'].includes(position.resolution.status)) && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950"><strong className="font-semibold">Tie:</strong> More than one option has the highest number of votes. No single winner is declared.</p>}
          {!position.tie && position.noResult && <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700"><strong>No result:</strong> No votes were cast for this position.</p>}
          {!position.tie && !position.noResult && unfilledSeats > 0 && position.resolution?.status !== 'vacant' && <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">No candidate received enough votes to fill {unfilledSeats} remaining {unfilledSeats === 1 ? 'seat' : 'seats'}.</p>}
          {position.resolution?.status === 'resolved' && (viewer === 'admin' || position.resolution.publishedAt) && <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-950"><strong>{position.resolution.publishedAt ? 'Final outcome:' : 'Outcome approved:'}</strong> {position.options.filter((option) => position.resolution?.winnerOptionIds.includes(option.optionId)).map((option) => option.label).join(', ')}. {position.resolution.method === 'runoff' ? 'Decided in Runoff.' : position.resolution.reason}</p>}
          {position.resolution?.status === 'vacant' && (viewer === 'admin' || position.resolution.publishedAt) && <p className="mb-4 rounded-lg border border-slate-300 bg-slate-100 px-3.5 py-2.5 text-sm text-slate-900"><strong>{position.resolution.winnerOptionIds.length ? `The remaining ${seats === 1 ? 'seat' : 'seats'} were declared vacant.` : 'Position declared vacant.'}</strong> {position.resolution.winnerOptionIds.length > 0 && `Confirmed winners: ${position.options.filter((option) => position.resolution?.winnerOptionIds.includes(option.optionId)).map((option) => option.label).join(', ')}. `}{position.resolution.reason}</p>}
          {position.tie && position.resolution && ['pending', 'runoff', 'unresolved'].includes(position.resolution.status) && <p className="mb-4 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-950">{viewer === 'public' ? 'No winner has been declared.' : `Resolution status: ${position.resolution.status === 'runoff' ? 'A runoff has been scheduled or reviewed.' : position.resolution.status === 'unresolved' ? 'The tie remains unresolved.' : 'Awaiting an authorised decision.'}`}</p>}
          <CandidateRows
            candidates={rankOptions(position.options)}
            winnerIds={normalWinnerIds}
            winnerLabel={position.resolution?.status === 'resolved' ? (published ? position.resolution.method === 'runoff' ? 'Winner (Runoff)' : 'Winner' : 'Approved outcome') : published ? 'Winner' : 'Leading'}
            tiedAtCutoffIds={tiedAtCutoffIds}
          />
          <AbstentionLine abstentions={position.abstentions} totalBallots={position.totalBallots} />
        </>}
      </section>;
    })}

    <p className="px-1 text-xs leading-relaxed text-slate-600">
      Candidate percentages use ballots cast for that position and round as the denominator, including abstentions. Runoff percentages use only ballots cast in that runoff round; they are never combined with Round 1 ballots.
    </p>
  </div>;
}
