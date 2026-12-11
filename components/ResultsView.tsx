'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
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

function WinnerBadge({ label }: { label: string }) {
  return <span className="mt-1 inline-flex min-h-6 items-center gap-1.5 rounded-full border border-emerald-200/70 bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800"><svg className="h-3.5 w-3.5 shrink-0 text-emerald-600" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z" clipRule="evenodd" /></svg>{label}</span>;
}
function RunoffInfoPopover({ round, tieSummary }: { round: RunoffRoundPresentation; tieSummary: string }) {
  const [open, setOpen] = useState(false); const rootRef = useRef<HTMLDivElement>(null); const panelId = useId();
  useEffect(() => { if (!open) return; const outside = (event: PointerEvent) => { if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false); }; const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); }; document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape); return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); }; }, [open]);
  return <div className="relative inline-flex" ref={rootRef}><button type="button" className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600" aria-label="Runoff information" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(v => !v)}><svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path strokeLinecap="round" strokeLinejoin="round" d="M9.8 9a2.25 2.25 0 114.05 1.35c-.8.95-1.85 1.2-1.85 2.65M12 16.5h.01"/></svg></button><div id={panelId} role="dialog" aria-label="Runoff context" aria-hidden={!open} inert={!open} className={`runoff-info-popover absolute right-0 top-full z-30 mt-2 w-[min(19rem,calc(100vw-3rem))] origin-top-right rounded-2xl bg-slate-900 p-3.5 text-left text-white shadow-xl ${open ? 'is-open' : ''}`}><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold">Decided in Runoff {round.roundNumber}</p><p className="mt-1 text-xs leading-relaxed text-slate-200">{round.participation} of {round.eligibleVoters} eligible voters participated after Round 1 ended in a {tieSummary} tie.</p></div><button type="button" aria-label="Close runoff information" className="-mr-1 -mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-lg text-slate-300 hover:bg-slate-700 hover:text-white" onClick={() => setOpen(false)}>×</button></div></div></div>;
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
  return <ul className="space-y-3">
    {ranked.map((candidate, index) => {
      const isWinner = winnerIds.includes(candidate.optionId) || candidate.isWinner === true;
      const isRunnerUp = !isWinner && candidate.optionId === runnerUpId;
      return <li key={candidate.optionId} className={`rounded-xl border p-4 sm:p-5 ${isWinner ? 'border-emerald-200 bg-emerald-50/65' : 'border-slate-200 bg-white'}`}>
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {candidate.imageUrl && <OptionAvatar label={candidate.label} imageUrl={candidate.imageUrl} size="sm" />}
            <div className="min-w-0 flex-1">
              <span className="block break-words font-semibold leading-snug capitalize text-slate-900">{candidate.label}</span>
              {isWinner && <WinnerBadge label={winnerLabel} />}
              {isRunnerUp && <span className="mt-1 inline-flex min-h-6 items-center rounded-full bg-slate-100 px-2.5 text-xs font-semibold text-slate-700">Runner-up</span>}
              {!isWinner && !isRunnerUp && tiedAtCutoffIds.includes(candidate.optionId) && <span className="mt-1 inline-flex min-h-6 items-center rounded-full bg-amber-100 px-2.5 text-xs font-semibold text-amber-950">Tied at seat cutoff</span>}
            </div>
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <span className="text-base font-bold text-slate-900">{candidate.percent}%</span>
            <span className="ml-1.5 text-xs text-slate-600">({candidate.votes})</span>
          </div>
        </div>
        <div className="results-progress-track mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${candidate.label}: ${candidate.percent} percent (${candidate.votes} votes)`}>
          <div className={`results-progress-fill h-full rounded-full ${isWinner ? 'bg-emerald-600' : 'bg-blue-600'}`} style={{ '--results-progress': `${Math.max(0, Math.min(100, candidate.percent))}%`, '--results-delay': `${index * 65}ms` } as CSSProperties} />
        </div>
      </li>;
    })}
  </ul>;
}

function RoundBreakdown({ round, label, winnerIds = [] }: { round: RunoffRoundPresentation; label: string; winnerIds?: string[] }) {
  return <section className="mt-3 rounded-lg border border-slate-200 p-3" aria-label={label}>
    <div className="flex flex-wrap items-baseline justify-between gap-1">
      <h3 className="text-sm font-semibold text-slate-900">{label}</h3>
      <p className="text-xs tabular-nums text-slate-600">{round.totalBallots} ballot{round.totalBallots === 1 ? '' : 's'} · {round.participation} of {round.eligibleVoters} eligible voters participated</p>
    </div>
    <div className="mt-2 space-y-1.5">
      {round.candidates.map((candidate) => <div key={candidate.optionId} className="flex justify-between gap-3 text-sm">
        <span className="min-w-0 flex-1 break-words capitalize leading-snug">{candidate.label}{winnerIds.includes(candidate.optionId) ? ' · Winner' : ''}</span>
        <span className="shrink-0 tabular-nums">{candidate.percent}% ({candidate.votes})</span>
      </div>)}
    </div>
    <AbstentionLine abstentions={round.abstentions} totalBallots={round.totalBallots} compact />
  </section>;
}

function roundOneLabel(position: PositionResult) {
  const ranked = rankOptions(position.options);
  return `Tied ${ranked.map((option) => option.votes).join('–')}`;
}

function RoundOneBreakdown({ position, runoff }: { position: PositionResult; runoff: PublishedRunoffPosition }) {
 const [open,setOpen]=useState(false); const panelId=useId(); const ranked=rankOptions(position.options); const max=ranked[0]?.votes??0; const topTie=max>0&&ranked.filter(o=>o.votes===max).length>1; const cutoff=ranked[Math.min(position.seats??1,ranked.length)-1]?.votes??0; const cutoffIds=position.tie&&cutoff>0?ranked.filter(o=>o.votes===cutoff).map(o=>o.optionId):[];
 return <section className="mt-3"><button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600" aria-expanded={open} aria-controls={panelId} onClick={()=>setOpen(v=>!v)}><span>{open?'Hide':'View'} Round 1 Breakdown <span className="font-medium text-slate-500">({roundOneLabel(position)})</span></span><svg className={`h-4 w-4 shrink-0 transition-transform duration-300 ease-out ${open?'rotate-180':''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m5 7.5 5 5 5-5" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
 <div id={panelId} className={`round-one-accordion ${open?'is-open':''}`} aria-hidden={!open} inert={!open}><div className="round-one-accordion-inner"><div className="mt-2 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-3.5" aria-label="Original election Round 1 breakdown"><div className="flex flex-wrap items-baseline justify-between gap-1"><h3 className="text-sm font-semibold text-slate-900">Round 1</h3><p className="text-xs text-slate-600">{position.totalBallots} ballot{position.totalBallots===1?'':'s'}</p></div><div className="mt-3 space-y-3">{ranked.map((o,index)=>{const tiedFirst=topTie&&o.votes===max;const tiedCutoff=cutoffIds.includes(o.optionId);const eliminated=o.votes<cutoff;const status=tiedFirst?'Tied 1st':tiedCutoff?'Tied at cutoff':eliminated?'Eliminated':o.isWinner?'Winner (Round 1)':'';return <div key={o.optionId}><div className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0 truncate font-medium capitalize text-slate-800">{o.label}</span><span className="shrink-0 tabular-nums text-slate-700">{o.percent}% ({o.votes})</span></div>{status&&<span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${tiedFirst||tiedCutoff?'bg-amber-100 text-amber-900':o.isWinner?'bg-emerald-100 text-emerald-800':'bg-slate-200 text-slate-700'}`}>{status}</span>}<div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200"><div className="results-progress-fill h-full rounded-full bg-blue-600" style={{ '--results-progress': `${Math.max(0,Math.min(100,o.percent))}%`, '--results-delay': `${index * 65}ms` } as CSSProperties}/></div></div>})}</div><AbstentionLine abstentions={position.abstentions} totalBallots={position.totalBallots} compact /></div>{runoff.rounds.slice(0,-1).map(round=><RoundBreakdown key={round.roundNumber} round={round} label={`Earlier Runoff ${round.roundNumber}`}/>)}</div></div></section>;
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
  const resultsRootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = resultsRootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const sections = root.querySelectorAll<HTMLElement>('.results-race');
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) (entry.target as HTMLElement).dataset.inView = entry.isIntersecting ? 'true' : 'false';
    }, { threshold: 0 });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [positions.length]);
  return <div ref={resultsRootRef} className="space-y-5">
    <div className="grid min-w-0 grid-cols-3 gap-2 sm:gap-3" aria-label="Election summary">
      <div className="card min-w-0 !p-3.5 sm:!p-4">
        <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">Turnout Rate</p>
        <p className="mt-1 truncate text-xl font-bold text-indigo-700 tabular-nums sm:text-3xl">{turnout.percent}%</p>
      </div>
      <div className="card min-w-0 !p-3.5 sm:!p-4">
        <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">Ballots Cast</p>
        <p className="mt-1 truncate text-xl font-bold text-slate-900 tabular-nums sm:text-3xl">{turnout.voted.toLocaleString('en-NG')}</p>
      </div>
      <div className="card min-w-0 !p-3.5 sm:!p-4">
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

      return <section key={position.position ?? 'poll'} className="card results-race" data-in-view="false" aria-labelledby={`results-position-${index}`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id={`results-position-${index}`} className="text-lg font-bold leading-snug text-slate-900">{position.position ?? 'Results'}</h2>
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 tabular-nums"><span>{seats} {seats===1?'seat':'seats'} · {hasDecidingRunoff?`${decidingRound!.totalBallots} runoff ballot${decidingRound!.totalBallots===1?'':'s'}`:`${position.totalBallots} ballot${position.totalBallots===1?'':'s'}`}</span>{hasRunoffOutcome&&<RunoffInfoPopover round={decidingRound!} tieSummary={rankOptions(position.options).map(o=>o.votes).join('–')}/>}</div>
        </div>

        {hasRunoffOutcome ? <>

          {fixedWinners.length > 0 && <p className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
            <strong>Seats secured in Round 1:</strong> {fixedWinners.map((option) => `${option.label} (${option.votes} votes, ${option.percent}%)`).join(', ')}.
          </p>}
          <CandidateRows candidates={decidingRound!.candidates} winnerIds={runoffWinnerIds} winnerLabel="Winner (Runoff)" runnerUpId={runnerUpId} />
          <AbstentionLine abstentions={decidingRound!.abstentions} totalBallots={decidingRound!.totalBallots} />
          <RoundOneBreakdown position={position} runoff={runoff!} />
        </> : <>
          {position.tie && (!position.resolution || !['resolved', 'vacant'].includes(position.resolution.status)) && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950"><strong className="font-semibold">Tie:</strong> More than one option has the highest number of votes. No single winner is declared.</p>}
          {!position.tie && position.noResult && <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700"><strong>No result:</strong> No votes were cast for this position.</p>}
          {!position.tie && !position.noResult && unfilledSeats > 0 && position.resolution?.status !== 'vacant' && <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">No candidate received enough votes to fill {unfilledSeats} remaining {unfilledSeats === 1 ? 'seat' : 'seats'}.</p>}
          {position.resolution?.status === 'resolved' && (viewer === 'admin' || position.resolution.publishedAt) && <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700"><strong>{position.resolution.publishedAt ? 'Final outcome:' : 'Outcome approved:'}</strong> {position.options.filter((option) => position.resolution?.winnerOptionIds.includes(option.optionId)).map((option) => option.label).join(', ')}. {position.resolution.method === 'runoff' ? 'Decided in Runoff.' : position.resolution.reason}</p>}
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

    <p className="px-1 pt-1 text-xs leading-relaxed text-slate-600">
      Candidate percentages use ballots cast for that position and round as the denominator, including abstentions. Runoff percentages use only ballots cast in that runoff round; they are never combined with Round 1 ballots.
    </p>
  </div>;
}
