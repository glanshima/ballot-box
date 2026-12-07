import { eq, inArray } from 'drizzle-orm';
import { computeRunoffResult } from '@/lib/runoff-results';
import { getDb } from '@/lib/db/client';
import { runoffRounds, tieResolutions } from '@/lib/db/schema';

/** Shows runoff tallies only after the corresponding Election Manager outcome is published. */
export async function PublicRunoffResults({ electionId }: { electionId: string }) {
  const resolutions = (await getDb().select().from(tieResolutions).where(eq(tieResolutions.electionId, electionId)))
    .filter((resolution) => resolution.status === 'resolved' && resolution.resolutionMethod === 'runoff' && resolution.publishedAt);
  if (!resolutions.length) return null;

  const rounds = await getDb().select().from(runoffRounds)
    .where(inArray(runoffRounds.tieResolutionId, resolutions.map((resolution) => resolution.id)))
    .orderBy(runoffRounds.roundNumber);
  const rows = await Promise.all(rounds.filter((round) => round.status === 'closed').map(async (round) => ({ round, result: await computeRunoffResult(round.id) })));

  return <section className="mt-8 space-y-4" aria-labelledby="published-runoff-results-heading">
    <div>
      <h2 id="published-runoff-results-heading" className="text-xl font-bold text-slate-900">Runoff results</h2>
      <p className="mt-1 text-sm text-slate-700">Runoff votes are counted separately from the original election totals above.</p>
    </div>
    {rows.map(({ round, result }) => {
      if (!result) return null;
      const resolution = resolutions.find((item) => item.id === round.tieResolutionId);
      const winners = result.options.filter((option) => resolution?.winnerOptionIds.includes(option.id));
      return <article key={round.id} className="card space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-semibold text-slate-900">{result.tie.position || 'Tied candidates'} · round {round.roundNumber}</h3>
          <p className="text-sm text-slate-700">{result.participation} of {round.eligibleVoterCount} eligible voters participated</p>
        </div>
        <ul className="divide-y divide-slate-100">
          {result.options.map((option) => <li key={option.id} className="flex justify-between gap-3 py-2 text-sm"><span>{option.label}</span><strong>{option.votes} vote(s)</strong></li>)}
          <li className="flex justify-between gap-3 py-2 text-sm"><span>Abstained</span><strong>{result.abstentions}</strong></li>
        </ul>
        {round === rows.filter((item) => item.round.tieResolutionId === round.tieResolutionId).at(-1)?.round && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-950"><strong>Published outcome:</strong> {winners.length ? winners.map((winner) => winner.label).join(', ') : 'No winner recorded'}.</p>}
      </article>;
    })}
  </section>;
}
