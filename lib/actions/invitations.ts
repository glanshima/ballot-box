'use server';

import { and, eq, inArray, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireElectionAction, requireSuperAction } from '@/lib/authz';
import { getDb, rowsOf } from '@/lib/db/client';
import { isUuid } from '@/lib/db/queries';
import { voters, type Election } from '@/lib/db/schema';
import { availableChannels } from '@/lib/messaging/channels';
import { drainOutbox, pauseOutbox, queueMessages, resumeOutbox, retryFailed } from '@/lib/messaging/outbox';
import { checkLimitClosed } from '@/lib/ratelimit';

// NOTE: a 'use server' file may only export async functions, so `maxDuration`
// is exported from the invitations page instead.
const refresh = (id: string) => revalidatePath(`/admin/elections/${id}`, 'layout');

async function assertInvitable(e: Election) {
  if (e.status !== 'draft' && e.status !== 'open') throw new AppError('Invitations can only be sent before voting closes.');
  const now = rowsOf<{ now: string }>(await getDb().execute(sql`SELECT now() AS now`))[0]?.now;
  if (!now || new Date(now) >= e.closesAt) throw new AppError('The scheduled voting window has ended. No new voting links can be issued.');
}

/** Next idempotency round for a voter+type, so a deliberate re-send is a new logical message but a double-click is not. */
async function nextRound(electionId: string, voterIds: string[], type: string): Promise<number> {
  if (voterIds.length === 0) return 1;
  const r = rowsOf<{ n: number }>(
    await getDb().execute(sql`SELECT COALESCE(MAX(split_part(idempotency_key, ':', 4)::int), 0) AS n FROM message_outbox
      WHERE election_id = ${electionId} AND type = ${type} AND status IN ('sent','failed','expired')`),
  );
  return Number(r[0]?.n ?? 0) + 1;
}

/**
 * Queue invitations for every voter who has not voted and is pending/failed, on the election's
 * channels (exactly one per voter), then kick a first batch inline (Hobby-safe: no frequent cron).
 */
export async function sendInvitations(electionId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    await assertInvitable(election);
    if (!(await checkLimitClosed('emailSend', user.email))) throw new AppError('Too many send requests. Please wait a few minutes.');
    const avail = availableChannels();
    if (!(election.deliveryChannels as string[]).every((c) => avail.includes(c as never))) {
      throw new AppError('A selected delivery channel is no longer configured. Review the Channels tab.');
    }
    const list = await getDb()
      .select({ id: voters.id, email: voters.email, phone: voters.phone, name: voters.name, hasVoted: voters.hasVoted })
      .from(voters)
      .where(and(eq(voters.electionId, electionId), eq(voters.hasVoted, false), inArray(voters.inviteStatus, ['pending', 'failed'])));
    if (list.length === 0) throw new AppError('Nobody is waiting for an invitation.');
    const round = await nextRound(electionId, list.map((v) => v.id), 'invitation');
    const q = await queueMessages(election, list, 'invitation', round);
    const d = await drainOutbox({ electionId, batch: 20 });
    await logAudit({ actor: user.email, action: 'invitations.queue', electionId, meta: { queued: q.queued, unreachable: q.unreachable.length } });
    refresh(electionId);
    return `Queued ${q.queued}; sent ${d.sent} so far.${q.unreachable.length ? ` ${q.unreachable.length} not reachable.` : ''} Keep the Sending panel open to continue.`;
  });
}

/** Re-send to one voter. A new logical message: rotates the token, so the previous link stops working. */
export async function resendInvitation(electionId: string, voterId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user, election } = await requireElectionAction(electionId);
    await assertInvitable(election);
    if (!(await checkLimitClosed('emailSend', user.email))) throw new AppError('Too many send requests. Please wait a few minutes.');
    if (!isUuid(voterId)) throw new AppError('Voter not found.');
    const [v] = await getDb()
      .select({ id: voters.id, email: voters.email, phone: voters.phone, name: voters.name, hasVoted: voters.hasVoted })
      .from(voters)
      .where(and(eq(voters.id, voterId), eq(voters.electionId, electionId)))
      .limit(1);
    if (!v) throw new AppError('Voter not found.');
    if (v.hasVoted) throw new AppError('This voter has already voted.');
    const round = await nextRound(electionId, [v.id], 'invitation');
    const q = await queueMessages(election, [v], 'invitation', round);
    if (q.unreachable[0]) throw new AppError(`Not reachable: ${q.unreachable[0].reason}.`);
    await drainOutbox({ electionId, batch: 5 });
    await logAudit({ actor: user.email, action: 'invitations.resend', electionId });
    refresh(electionId);
    return 'Invitation queued (previous link stops working once the new one is sent).';
  });
}

/** Drain the next batch (also called by the Sending panel every ~60s while open). */
export async function sendNextBatch(electionId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { election } = await requireElectionAction(electionId);
    await assertInvitable(election);
    const d = await drainOutbox({ electionId, batch: 20 });
    refresh(electionId);
    const hit = d.quotaHit.length ? ` Daily limit reached on ${d.quotaHit.join(', ')}; resumes tomorrow.` : '';
    return `Sent ${d.sent}, retrying ${d.retried}, fell back ${d.fellBack}, failed ${d.failed}.${hit}`;
  });
}

export async function setSendingPaused(electionId: string, paused: boolean, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user } = await requireElectionAction(electionId);
    await (paused ? pauseOutbox(electionId) : resumeOutbox(electionId));
    await logAudit({ actor: user.email, action: paused ? 'outbox.pause' : 'outbox.resume', electionId });
    refresh(electionId);
    return paused ? 'Sending paused.' : 'Sending resumed.';
  });
}

export async function retryFailedMessages(electionId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user } = await requireElectionAction(electionId);
    await retryFailed(electionId);
    await logAudit({ actor: user.email, action: 'outbox.retry_failed', electionId });
    refresh(electionId);
    return 'Failed messages re-queued.';
  });
}


/**
 * Quarantine reconciliation is platform-controlled. A Super Admin may unlock
 * one unknown message only after checking the provider logs and confirming
 * that the provider did not accept it. This does not send or retry anything.
 */
export async function confirmUnknownDeliveryNotSent(electionId: string, outboxId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const user = await requireSuperAction();
    if (!isUuid(electionId) || !isUuid(outboxId)) throw new AppError('Invalid message reference.');
    // Update and audit in one statement: a successful reconciliation can never
    // be recorded without its immutable audit event (or vice versa).
    const changed = rowsOf<{ id: string }>(await getDb().execute(sql`
      WITH changed AS (
        UPDATE message_outbox
        SET status = 'failed', last_error = 'administrator_confirmed_no_provider_delivery'
        WHERE id = ${outboxId}::uuid
          AND election_id = ${electionId}::uuid
          AND status = 'unknown'
          AND type <> 'otp'
        RETURNING id, type, channel
      )
      INSERT INTO audit_log (actor, actor_id, action, election_id, target_type, target_id, meta)
      SELECT ${user.email}, ${user.id}::uuid, 'outbox.reconcile_unknown_not_sent',
        ${electionId}::uuid, 'message_outbox', changed.id::text,
        jsonb_build_object(
          'confirmation', 'provider_logs_checked_no_delivery',
          'type', changed.type,
          'channel', changed.channel
        )
      FROM changed
      RETURNING target_id AS id
    `));
    if (!changed[0]) throw new AppError('This message is no longer eligible for reconciliation. Refresh the page and check its current status.');
    refresh(electionId);
    return 'No delivery was confirmed and the message is now eligible for a deliberate retry. BallotBox has not sent it.';
  });
}

/** Retry exactly one message that a Super Admin previously reconciled as not sent. */
export async function retryReconciledDelivery(electionId: string, outboxId: string, _p: ActionState, _fd: FormData) {
  return run(async () => {
    const { user } = await requireElectionAction(electionId, 'election.notifications.manage');
    if (!isUuid(electionId) || !isUuid(outboxId)) throw new AppError('Invalid message reference.');
    const changed = rowsOf<{ id: string }>(await getDb().execute(sql`
      WITH changed AS (
        UPDATE message_outbox
        SET status = 'queued', attempts = 0, scheduled_for = now(),
            last_error = 'administrator_reconciled_not_sent_retry_queued'
        WHERE id = ${outboxId}::uuid
          AND election_id = ${electionId}::uuid
          AND status = 'failed'
          AND last_error = 'administrator_confirmed_no_provider_delivery'
          AND type <> 'otp'
        RETURNING id, type, channel
      )
      INSERT INTO audit_log (actor, actor_id, action, election_id, target_type, target_id, meta)
      SELECT ${user.email}, ${user.id}::uuid, 'outbox.retry_reconciled_delivery',
        ${electionId}::uuid, 'message_outbox', changed.id::text,
        jsonb_build_object('confirmation', 'previously_reconciled_not_sent', 'type', changed.type, 'channel', changed.channel)
      FROM changed
      RETURNING target_id AS id
    `));
    if (!changed[0]) throw new AppError('This message is not eligible for an individual retry. Refresh and verify its status.');
    refresh(electionId);
    return 'This message alone has been queued for retry. It has not necessarily been sent yet.';
  });
}
