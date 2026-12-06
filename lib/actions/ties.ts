'use server';

import { and, count, eq, inArray } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireElectionAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { runoffParticipants, runoffRounds, tieResolutions, voters } from '@/lib/db/schema';
import { computeResults } from '@/lib/results';
import { generateToken, hashToken } from '@/lib/tokens';
import { encrypt } from '@/lib/crypto';
import { computeRunoffResult } from '@/lib/runoff-results';

const refresh = (id: string) => revalidatePath(`/admin/elections/${id}`, 'layout');
const isoDate = z.string().datetime({ offset: true }).transform((v) => new Date(v));

async function getCutoffTie(electionId: string, position: string) {
  const result = await computeResults(electionId);
  const p = result.positions.find((x) => (x.position ?? '') === position);
  if (!p?.tie) throw new AppError('This position does not currently have a tie at the last available seat.');
  const seats = p.seats ?? 1;
  const cutoff = [...p.options].map((x) => x.votes).sort((a, b) => b - a)[Math.min(seats, p.options.length) - 1] ?? 0;
  return { seats, ids: p.options.filter((x) => x.votes === cutoff && cutoff > 0).map((x) => x.optionId), fixed: p.options.filter((x) => x.votes > cutoff).map((x) => x.optionId) };
}

export async function scheduleRunoff(electionId: string, position: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    if (election.status !== 'closed' && election.status !== 'published') throw new AppError('Runoffs can be configured after original voting has closed.');
    const data = z.object({ eligibility: z.enum(['original_nonvoters', 'all_voters']), opensAt: isoDate, closesAt: isoDate, instructions: z.string().trim().max(1000).optional() }).strict().parse({
      eligibility: getStr(fd, 'eligibility'), opensAt: getStr(fd, 'opensAt'), closesAt: getStr(fd, 'closesAt'), instructions: getStr(fd, 'instructions') || undefined,
    });
    if (data.opensAt <= new Date() || data.closesAt <= data.opensAt) throw new AppError('Choose a future opening time and a closing time after it. Enter times in UTC.');
    const tied = await getCutoffTie(electionId, position);
    const db = getDb();
    let [resolution] = await db.select().from(tieResolutions).where(and(eq(tieResolutions.electionId, electionId), eq(tieResolutions.position, position), inArray(tieResolutions.status, ['pending', 'runoff']))).limit(1);
    if (!resolution) [resolution] = await db.insert(tieResolutions).values({ electionId, position, seats: tied.seats, status: 'pending', resolutionMethod: 'runoff', tiedOptionIds: tied.ids, fixedWinnerOptionIds: tied.fixed, createdBy: user.email }).returning();
    if (!resolution) throw new AppError('Could not create tie record.');
    if (resolution.status !== 'pending' && resolution.status !== 'runoff') throw new AppError('This tie already has a final resolution.');
    const [activeRound] = await db.select({ id: runoffRounds.id }).from(runoffRounds).where(and(eq(runoffRounds.tieResolutionId, resolution.id), eq(runoffRounds.status, 'scheduled'))).limit(1);
    if (activeRound) throw new AppError('A runoff round is already scheduled or open for this tie.');
    const prior = await db.select({ n: count() }).from(runoffRounds).where(eq(runoffRounds.tieResolutionId, resolution.id));
    const roundNumber = Number(prior[0]?.n ?? 0) + 1;
    const electorate = await db.select({ id: voters.id }).from(voters).where(data.eligibility === 'original_nonvoters' ? and(eq(voters.electionId, electionId), eq(voters.hasVoted, false)) : eq(voters.electionId, electionId));
    if (!electorate.length) throw new AppError(data.eligibility === 'original_nonvoters' ? 'No eligible non-voters remain in the original register. Choose all voters explicitly if your rules allow it.' : 'The original election register is empty.');
    const [round] = await db.insert(runoffRounds).values({ tieResolutionId: resolution.id, electionId, roundNumber, eligibility: data.eligibility, opensAt: data.opensAt, closesAt: data.closesAt, instructions: data.instructions ?? null, eligibleVoterCount: electorate.length, createdBy: user.email }).returning();
    if (!round) throw new AppError('Could not schedule the runoff.');
    const participants = electorate.map((v) => { const token = generateToken(); return { runoffRoundId: round.id, voterId: v.id, tokenHash: hashToken(token), tokenEnc: encrypt(token) }; });
    for (let i = 0; i < participants.length; i += 400) await db.insert(runoffParticipants).values(participants.slice(i, i + 400));
    await db.update(tieResolutions).set({ status: 'runoff', resolutionMethod: 'runoff', tiedOptionIds: tied.ids, fixedWinnerOptionIds: tied.fixed, seats: tied.seats, updatedAt: new Date() }).where(eq(tieResolutions.id, resolution.id));
    await logAudit({ actor: user.email, action: 'tie.runoff.schedule', electionId, meta: { position, resolutionId: resolution.id, roundId: round.id, roundNumber, eligibility: data.eligibility, eligibleVoterCount: electorate.length, opensAt: data.opensAt.toISOString(), closesAt: data.closesAt.toISOString(), tiedOptionIds: tied.ids } });
    refresh(electionId);
    return `Runoff round ${roundNumber} scheduled for ${electorate.length} eligible voter(s). Download its links from the runoff page.`;
  });
}

export async function resolveTie(electionId: string, position: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    if (election.status !== 'closed' && election.status !== 'published') throw new AppError('Resolve ties after original voting has closed.');
    const method = getStr(fd, 'method');
    if (!['constitution', 'manual', 'vacant'].includes(method ?? '')) throw new AppError('Choose a valid resolution method.');
    const reason = getStr(fd, 'reason')?.trim() ?? '';
    if (reason.length < 10 || reason.length > 1000) throw new AppError('Record the governing rule or explanation (10–1000 characters).');
    const tied = await getCutoffTie(electionId, position);
    const winnerOptionIds = fd.getAll('winnerOptionIds').filter((v): v is string => typeof v === 'string');
    const remainingSeats = Math.max(1, tied.seats - tied.fixed.length);
    if (method !== 'vacant' && (winnerOptionIds.length !== remainingSeats || winnerOptionIds.some((id) => !tied.ids.includes(id)) || new Set(winnerOptionIds).size !== winnerOptionIds.length)) throw new AppError(`Select exactly ${remainingSeats} tied contestant(s) for the remaining seat(s).`);
    const db = getDb();
    const [existing] = await db.select().from(tieResolutions).where(and(eq(tieResolutions.electionId, electionId), eq(tieResolutions.position, position))).orderBy(tieResolutions.createdAt).limit(1);
    if (existing) {
      const [activeRound] = await db.select({ id: runoffRounds.id }).from(runoffRounds).where(and(eq(runoffRounds.tieResolutionId, existing.id), eq(runoffRounds.status, 'scheduled'))).limit(1);
      if (activeRound) throw new AppError('Cancel or complete the scheduled runoff before choosing another resolution.');
    }
    const allWinners = [...tied.fixed, ...winnerOptionIds];
    const values = { status: method === 'vacant' ? 'vacant' as const : 'resolved' as const, resolutionMethod: method as 'constitution' | 'manual' | 'vacant', winnerOptionIds: allWinners, fixedWinnerOptionIds: tied.fixed, reason, approvedBy: user.email, approvedAt: new Date(), updatedAt: new Date(), tiedOptionIds: tied.ids, seats: tied.seats };
    if (existing) await db.update(tieResolutions).set(values).where(eq(tieResolutions.id, existing.id));
    else await db.insert(tieResolutions).values({ electionId, position, createdBy: user.email, ...values });
    await logAudit({ actor: user.email, action: 'tie.resolve', electionId, meta: { position, method, winnerOptionIds: allWinners, reason, tiedOptionIds: tied.ids } });
    refresh(electionId);
    return method === 'vacant' ? 'Position marked vacant with an audit record.' : 'Tie outcome approved and recorded.';
  });
}

export async function closeRunoff(electionId: string, runoffRoundId: string) {
  return run(async () => {
    const { user } = await requireElectionAction(electionId);
    const [round] = await getDb().select().from(runoffRounds).where(and(eq(runoffRounds.id, runoffRoundId), eq(runoffRounds.electionId, electionId))).limit(1);
    if (!round || round.status === 'cancelled' || round.status === 'closed') throw new AppError('This runoff cannot be closed.');
    if (new Date() < round.opensAt) throw new AppError('This runoff has not opened yet.');
    await getDb().update(runoffRounds).set({ status: 'closed', closedBy: user.email }).where(eq(runoffRounds.id, round.id));
    await logAudit({ actor: user.email, action: 'tie.runoff.close', electionId, meta: { runoffRoundId } });
    refresh(electionId);
    return 'Runoff voting closed. Review and approve its result.';
  });
}

export async function approveRunoff(electionId: string, runoffRoundId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user } = await requireElectionAction(electionId);
    const result = await computeRunoffResult(runoffRoundId);
    if (!result || result.round.electionId !== electionId || result.round.status !== 'closed') throw new AppError('Close the runoff before approving its outcome.');
    if (!result.winners.length) {
      const outcome = result.noResult ? 'no_result' : 'tie';
      await logAudit({ actor: user.email, action: 'tie.runoff.review', electionId, meta: { runoffRoundId, position: result.tie.position, outcome } });
      refresh(electionId);
      return result.noResult ? 'No result in this runoff; the position remains unresolved.' : 'The runoff is still tied. Schedule another round and choose its eligibility policy again.';
    }
    const winnerOptionIds = [...result.tie.fixedWinnerOptionIds, ...result.winners.map((winner) => winner.id)];
    await getDb().update(tieResolutions).set({ status: 'resolved', resolutionMethod: 'runoff', winnerOptionIds, reason: getStr(fd, 'reason')?.trim() || 'Approved after runoff result review.', approvedBy: user.email, approvedAt: new Date(), updatedAt: new Date() }).where(eq(tieResolutions.id, result.tie.id));
    await logAudit({ actor: user.email, action: 'tie.runoff.approve', electionId, meta: { runoffRoundId, position: result.tie.position, winnerOptionIds } });
    refresh(electionId);
    return `Runoff winner(s) approved: ${result.winners.map((winner) => winner.label).join(', ')}.`;
  });
}

export async function publishTieResolution(electionId: string, resolutionId: string) {
  return run(async () => {
    const { user } = await requireElectionAction(electionId);
    const [resolution] = await getDb().select().from(tieResolutions).where(and(eq(tieResolutions.id, resolutionId), eq(tieResolutions.electionId, electionId))).limit(1);
    if (!resolution || !['resolved', 'vacant'].includes(resolution.status) || !resolution.approvedAt) throw new AppError('Approve a tie outcome before publishing it.');
    if (resolution.publishedAt) throw new AppError('This tie outcome has already been published.');
    await getDb().update(tieResolutions).set({ publishedBy: user.email, publishedAt: new Date(), updatedAt: new Date() }).where(eq(tieResolutions.id, resolution.id));
    await logAudit({ actor: user.email, action: 'tie.publish', electionId, meta: { resolutionId, position: resolution.position, winnerOptionIds: resolution.winnerOptionIds, status: resolution.status } });
    refresh(electionId);
    revalidatePath(`/results/${electionId}`);
    return 'Resolved position result published.';
  });
}

export async function cancelRunoff(electionId: string, runoffRoundId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user } = await requireElectionAction(electionId);
    const reason = getStr(fd, 'reason')?.trim() ?? '';
    if (reason.length < 10 || reason.length > 500) throw new AppError('Enter a cancellation reason between 10 and 500 characters.');
    const [round] = await getDb().select().from(runoffRounds).where(and(eq(runoffRounds.id, runoffRoundId), eq(runoffRounds.electionId, electionId))).limit(1);
    if (!round || round.status !== 'scheduled' || new Date() >= round.opensAt) throw new AppError('Only a scheduled runoff that has not opened can be cancelled.');
    await getDb().update(runoffRounds).set({ status: 'cancelled', closedBy: user.email }).where(eq(runoffRounds.id, round.id));
    await logAudit({ actor: user.email, action: 'tie.runoff.cancel', electionId, meta: { runoffRoundId, reason } });
    refresh(electionId);
    return 'Runoff cancelled. Its previous links no longer work.';
  });
}

export async function rescheduleRunoff(electionId: string, runoffRoundId: string, _p: ActionState, fd: FormData) {
  return run(async () => {
    const { user } = await requireElectionAction(electionId);
    const data = z.object({ opensAt: isoDate, closesAt: isoDate, reason: z.string().trim().min(10).max(500) }).strict().parse({ opensAt: getStr(fd, 'opensAt'), closesAt: getStr(fd, 'closesAt'), reason: getStr(fd, 'reason') });
    if (data.opensAt <= new Date() || data.closesAt <= data.opensAt) throw new AppError('Choose a future opening time and a later closing time.');
    const [round] = await getDb().select().from(runoffRounds).where(and(eq(runoffRounds.id, runoffRoundId), eq(runoffRounds.electionId, electionId))).limit(1);
    if (!round || round.status !== 'scheduled' || new Date() >= round.opensAt) throw new AppError('Only a scheduled runoff that has not opened can be rescheduled.');
    await getDb().update(runoffRounds).set({ opensAt: data.opensAt, closesAt: data.closesAt }).where(eq(runoffRounds.id, round.id));
    await logAudit({ actor: user.email, action: 'tie.runoff.reschedule', electionId, meta: { runoffRoundId, from: { opensAt: round.opensAt.toISOString(), closesAt: round.closesAt.toISOString() }, to: { opensAt: data.opensAt.toISOString(), closesAt: data.closesAt.toISOString() }, reason: data.reason } });
    refresh(electionId);
    return 'Runoff schedule updated.';
  });
}
