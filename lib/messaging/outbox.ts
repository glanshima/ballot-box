import { and, eq, inArray, sql } from 'drizzle-orm';
import { generateAccessCode, hashAccessCode } from '../crypto';
import { getDb, rowsOf } from '../db/client';
import { elections, messageOutbox, voters, type Election, type OutboxRow } from '../db/schema';
import { formatInTimeZone } from '../timezone';
import { appUrl } from '../env';
import { issueMessageToken } from '../invitations';
import {
  addressFor,
  MAX_ATTEMPTS,
  onFailure,
  pickChannel,
  remainingBudget,
  retryDelayMs,
  unreachableReason,
} from './channels';
import { sendMessage, type Channel } from './index';
import { renderTemplate, type TemplateKey } from './templates';

const DEFAULT_BUDGET = 100; // conservative fallback when *_DAILY_BUDGET is unset
export function channelBudget(channel: Channel, env: Record<string, string | undefined> = process.env): number {
  const n = Number.parseInt(env[`${channel.toUpperCase()}_DAILY_BUDGET`] ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_BUDGET;
}
export const otpReservePct = (env: Record<string, string | undefined> = process.env) => {
  const n = Number.parseInt(env.OTP_RESERVE_PCT ?? '', 10);
  return Number.isFinite(n) ? n : 40;
};

/** Messages sent today on a channel (DB date). */
export async function sentToday(channel: Channel): Promise<{ sent: number; otp: number }> {
  const res = await getDb().execute(sql`
    SELECT sent_count AS sent, otp_sent_count AS otp FROM message_daily_stats
    WHERE day = CURRENT_DATE AND channel = ${channel}`);
  const r = rowsOf<{ sent: number; otp: number }>(res)[0];
  return { sent: Number(r?.sent ?? 0), otp: Number(r?.otp ?? 0) };
}

/** Atomic per-day counter increment (DB time). OTP sends count against the same budget. */
export async function recordSent(channel: Channel, isOtp: boolean) {
  await getDb().execute(sql`
    INSERT INTO message_daily_stats (day, channel, sent_count, otp_sent_count)
    VALUES (CURRENT_DATE, ${channel}, 1, ${isOtp ? 1 : 0})
    ON CONFLICT (day, channel) DO UPDATE
      SET sent_count = message_daily_stats.sent_count + 1,
          otp_sent_count = message_daily_stats.otp_sent_count + ${isOtp ? 1 : 0}`);
}

export type VoterAddr = { id: string; email: string | null; phone: string | null; name: string | null; hasVoted: boolean };

export type QueueResult = { queued: number; unreachable: { voterId: string; reason: string }[]; skipped: number };

export type ElectionLifecycleNotice = Extract<TemplateKey, 'election_launched' | 'voting_closed' | 'results_published'>;

/** Queue email-only notices for voters who received an invitation or reminder by email. */
export async function queueLifecycleEmailNotice(
  election: Pick<Election, 'id' | 'title' | 'opensAt' | 'closesAt' | 'timezone' | 'electionKind'>,
  type: ElectionLifecycleNotice,
  resultsPublic = false,
): Promise<number> {
  if (election.electionKind === 'demo') return 0;
  const recipients = rowsOf<{ id: string; email: string; name: string | null }>(await getDb().execute(sql`
    SELECT v.id, v.email, v.name
    FROM voters v
    WHERE v.election_id = ${election.id} AND v.email IS NOT NULL AND v.email_invitation_delivered = true
  `));
  const db = getDb();
  let queued = 0;
  for (let i = 0; i < recipients.length; i += 500) {
    const values = recipients.slice(i, i + 500).map((v) => ({
      electionId: election.id,
      voterId: v.id,
      type,
      channel: 'email' as const,
      channelsTried: ['email'],
      toAddress: v.email,
      templateKey: type,
      payload: {
        name: v.name ?? '', electionTitle: election.title,
        opens: formatInTimeZone(election.opensAt, election.timezone),
        closes: formatInTimeZone(election.closesAt, election.timezone),
        resultsPublic,
      },
      idempotencyKey: `${election.id}:${v.id}:${type}:1`,
    }));
    const inserted = await db.insert(messageOutbox).values(values).onConflictDoNothing().returning({ id: messageOutbox.id });
    queued += inserted.length;
  }
  return queued;
}

/**
 * Queue ONE logical message per voter on the first channel (by priority) the voter has an address for.
 * The idempotency key `{election}:{voter}:{type}:{n}` makes double-clicks and concurrent queueing a no-op:
 * a unique-violation is swallowed by ON CONFLICT DO NOTHING. Raw tokens/codes are NOT stored here.
 */
export async function queueMessages(
  election: Pick<Election, 'id' | 'title' | 'opensAt' | 'closesAt' | 'timezone' | 'deliveryChannels' | 'electionKind'>,
  list: VoterAddr[],
  type: Extract<TemplateKey, 'invitation' | 'reminder' | 'blind_code' | 'access_code_notice' | 'schedule_update'>,
  round = 1,
): Promise<QueueResult> {
  if (election.electionKind === 'demo') return { queued: 0, unreachable: [], skipped: list.length };
  const order = election.deliveryChannels as Channel[];
  const rows: (typeof messageOutbox.$inferInsert)[] = [];
  const unreachable: QueueResult['unreachable'] = [];
  for (const v of list) {
    if (v.hasVoted && type !== 'blind_code') continue;
    const channel = pickChannel(v, order);
    if (!channel) {
      unreachable.push({ voterId: v.id, reason: unreachableReason(v, order) ?? 'not reachable' });
      continue;
    }
    rows.push({
      electionId: election.id,
      voterId: v.id,
      type,
      channel,
      channelsTried: [channel],
      toAddress: addressFor(v, channel)!,
      templateKey: type,
      // Template variables only. No token, no code.
      payload: {
        name: v.name ?? '', electionTitle: election.title,
        opens: formatInTimeZone(election.opensAt, election.timezone),
        closes: formatInTimeZone(election.closesAt, election.timezone),
      },
      idempotencyKey: `${election.id}:${v.id}:${type}:${round}`,
    });
  }
  let queued = 0;
  const db = getDb();
  for (let i = 0; i < rows.length; i += 500) {
    const ins = await db.insert(messageOutbox).values(rows.slice(i, i + 500)).onConflictDoNothing().returning({ voterId: messageOutbox.voterId });
    queued += ins.length;
    const ids = ins.map((r) => r.voterId).filter((x): x is string => !!x);
    if (ids.length) await db.update(voters).set({ deliveryStatus: 'queued' }).where(inArray(voters.id, ids));
  }
  return { queued, unreachable, skipped: rows.length - queued };
}

export type DrainSummary = {
  sent: number;
  failed: number;
  unknown: number;
  retried: number;
  fellBack: number;
  quotaHit: Channel[];
  budgetLeft: Record<Channel, number>;
};

/**
 * Drain a small batch. Safe to call concurrently: rows are claimed with FOR UPDATE SKIP LOCKED.
 * Bulk mail may use `budget - reserve`; the reserve is kept for OTPs.
 * NEVER falls back on quotaExceeded: the row stays queued on its current channel.
 */
export async function drainOutbox(opts: { electionId?: string; batch?: number; lifecycleOnly?: boolean } = {}): Promise<DrainSummary> {
  const batch = Math.min(50, Math.max(1, opts.batch ?? 20));
  const db = getDb();
  const summary: DrainSummary = { sent: 0, failed: 0, unknown: 0, retried: 0, fellBack: 0, quotaHit: [], budgetLeft: { email: 0, sms: 0, whatsapp: 0 } };

  // A worker may have crashed after the provider accepted the request. Treat stale
  // claims as ambiguous; never automatically resend them and risk duplicate email.
  const stale = await db.execute(sql`UPDATE message_outbox SET status = 'unknown', last_error = 'worker_interrupted_delivery_unknown'
    WHERE status = 'sending' AND scheduled_for < now() - interval '5 minutes' RETURNING id`);
  summary.unknown += rowsOf<{ id: string }>(stale).length;

  for (const channel of ['email', 'sms', 'whatsapp'] as Channel[]) {
    const { sent } = await sentToday(channel);
    const left = remainingBudget(channelBudget(channel), otpReservePct(), sent, 'bulk');
    summary.budgetLeft[channel] = left;
    if (left <= 0) continue;
    const limit = Math.min(batch, left);

    const claimed = rowsOf<Record<string, unknown>>(
      await db.execute(sql`
        UPDATE message_outbox o
        SET status = 'sending', attempts = o.attempts + 1, scheduled_for = now()
        FROM (
          SELECT id FROM message_outbox
          WHERE status = 'queued' AND channel = ${channel} AND scheduled_for <= now()
            AND type <> 'otp'
            ${opts.lifecycleOnly ? sql`AND type IN ('election_launched','voting_closed','results_published') AND channel = 'email'` : sql``}
            ${opts.electionId ? sql`AND election_id = ${opts.electionId}` : sql``}
          ORDER BY scheduled_for ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        ) pick
        WHERE o.id = pick.id
        RETURNING o.id`),
    );
    for (const c of claimed) {
      const [row] = await db.select().from(messageOutbox).where(eq(messageOutbox.id, String(c.id))).limit(1);
      if (!row) continue;
      const stop = await deliverOne(row, summary);
      if (stop === 'quota') {
        summary.quotaHit.push(channel);
        // Put back everything else we claimed for this channel.
        await db.execute(sql`UPDATE message_outbox SET status = 'queued', attempts = GREATEST(attempts - 1, 0)
          WHERE status = 'sending' AND channel = ${channel} ${opts.electionId ? sql`AND election_id = ${opts.electionId}` : sql``}`);
        break;
      }
    }
  }
  return summary;
}

async function deliverOne(row: OutboxRow, summary: DrainSummary): Promise<'ok' | 'quota'> {
  const db = getDb();
  const [e] = await db.select().from(elections).where(eq(elections.id, row.electionId)).limit(1);
  const [v] = row.voterId ? await db.select().from(voters).where(eq(voters.id, row.voterId)).limit(1) : [];
  // Defence in depth: no demo election may ever reach a messaging provider, even
  // if an old/forged outbox row is picked up by a cron retry.
  if (e?.electionKind === 'demo') {
    await db.update(messageOutbox).set({ status: 'expired', lastError: 'demo_election_no_delivery' }).where(eq(messageOutbox.id, row.id));
    return 'ok';
  }
  const dbNow = rowsOf<{ now: string }>(await db.execute(sql`SELECT now() AS now`))[0]?.now;
  const lifecycleNotice = row.type === 'election_launched' || row.type === 'voting_closed' || row.type === 'results_published';
  const staleLaunchNotice = row.type === 'election_launched' && e?.status !== 'open';
  const staleCloseNotice = row.type === 'voting_closed' && !['closed', 'published'].includes(e?.status ?? '');
  const stalePublishedNotice = row.type === 'results_published' && e?.status !== 'published';
  const regularMessageExpired = !lifecycleNotice && !!e && (e.status === 'closed' || e.status === 'published' || !dbNow || new Date(dbNow) >= e.closesAt);
  if (!e || !v || (v.hasVoted && row.type !== 'blind_code' && !lifecycleNotice) || staleLaunchNotice || staleCloseNotice || stalePublishedNotice || regularMessageExpired || (lifecycleNotice && row.channel !== 'email')) {
    await db.update(messageOutbox).set({ status: 'expired' }).where(eq(messageOutbox.id, row.id));
    return 'ok';
  }

  const p = row.payload as { name?: string; electionTitle: string; opens?: string; closes?: string; resultsPublic?: boolean };
  const key = row.type as TemplateKey;
  const channel = row.channel as Channel;
  const vars: Parameters<typeof renderTemplate>[2] = {
    name: p.name,
    electionTitle: p.electionTitle,
    opens: p.opens,
    closes: p.closes,
    resultsPublic: p.resultsPublic,
    resultsUrl: p.resultsPublic ? `${appUrl()}/results/${e.id}` : undefined,
    branding: e,
  };

  // Secrets are created NOW, used for this one send, and never stored in plaintext.
  if (key === 'invitation' || key === 'reminder') {
    const { link } = await issueMessageToken(v.id, e.closesAt, row.idempotencyKey);
    vars.link = link;
  } else if (key === 'blind_code') {
    const code = generateAccessCode();
    await db
      .update(voters)
      .set({ accessCodeHash: await hashAccessCode(code), accessCodeSetAt: new Date(), codeFailedAttempts: 0, codeLockedUntil: null })
      .where(eq(voters.id, v.id));
    vars.code = code;
  }

  const r = renderTemplate(key, channel, vars);
  const res = await sendMessage(channel, {
    to: row.toAddress,
    fromName: e.brandingMode && e.brandingMode !== 'none' && e.brandingOrgName ? `${e.brandingOrgName.trim().slice(0, 70)} via Ballot Box` : undefined,
    subject: r.subject,
    text: r.text,
    html: r.html,
    templateKey: row.templateKey,
    vars: r.whatsappVars,
    tags: { type: row.type },
    purpose: 'bulk',
    idempotencyKey: row.idempotencyKey,
  });

  if (res.ok) {
    await db.update(messageOutbox).set({ status: 'sent', sentAt: new Date(), providerId: res.providerId ?? null, lastError: null }).where(eq(messageOutbox.id, row.id));
    await recordSent(channel, false);
    if (!lifecycleNotice) {
      const set: Partial<typeof voters.$inferInsert> = { deliveryStatus: 'sent' };
      if (key === 'invitation' || key === 'reminder') set.inviteStatus = 'sent';
      if ((key === 'invitation' || key === 'reminder') && channel === 'email') set.emailInvitationDelivered = true;
      await db.update(voters).set(set).where(eq(voters.id, v.id));
    }
    summary.sent++;
    return 'ok';
  }

  const tried = [...new Set([...(row.channelsTried as Channel[]), channel])];
  const next = lifecycleNotice ? undefined : pickChannel(v, e.deliveryChannels as Channel[], tried);
  const action = onFailure(res, row.attempts, !!next);

  if (action === 'wait_quota') {
    await db.update(messageOutbox).set({ status: 'queued', attempts: Math.max(0, row.attempts - 1), lastError: res.reason.slice(0, 40) }).where(eq(messageOutbox.id, row.id));
    return 'quota';
  }
  if (action === 'unknown') {
    await db.update(messageOutbox).set({ status: 'unknown', lastError: res.reason.slice(0, 80), channelsTried: tried }).where(eq(messageOutbox.id, row.id));
    summary.unknown++;
    return 'ok';
  }
  if (action === 'retry') {
    await db.update(messageOutbox).set({ status: 'queued', lastError: res.reason.slice(0, 40), scheduledFor: new Date(Date.now() + retryDelayMs(row.attempts)) }).where(eq(messageOutbox.id, row.id));
    summary.retried++;
    return 'ok';
  }
  if (action === 'fallback' && next) {
    // Same logical message moves to the voter's next channel; the idempotency key is unchanged,
    // so it can never be queued a second time alongside.
    await db
      .update(messageOutbox)
      .set({ status: 'queued', channel: next, toAddress: addressFor(v, next)!, channelsTried: [...tried, next], attempts: 0, lastError: res.reason.slice(0, 40), scheduledFor: new Date() })
      .where(eq(messageOutbox.id, row.id));
    summary.fellBack++;
    return 'ok';
  }
  await db.update(messageOutbox).set({ status: 'failed', lastError: res.reason.slice(0, 40), channelsTried: tried }).where(eq(messageOutbox.id, row.id));
  if (!lifecycleNotice) await db.update(voters).set({ deliveryStatus: res.reason === 'bounce' ? 'bounced' : 'failed', inviteStatus: key === 'invitation' || key === 'reminder' ? 'failed' : undefined }).where(eq(voters.id, v.id));
  summary.failed++;
  return 'ok';
}

/** Panel numbers: totals per channel and status, plus today's budget use. Never tokens. */
export async function outboxStats(electionId: string) {
  const rows = rowsOf<{ channel: Channel; status: string; type: string; n: number }>(
    await getDb().execute(sql`SELECT channel, status, type, count(*)::int AS n FROM message_outbox WHERE election_id = ${electionId} AND type <> 'otp' GROUP BY 1,2,3`),
  );
  return rows;
}

export async function pendingLifecycleEmailNotices(electionId: string): Promise<number> {
  const row = rowsOf<{ n: number }>(await getDb().execute(sql`
    SELECT count(*)::int AS n FROM message_outbox
    WHERE election_id = ${electionId} AND channel = 'email'
      AND type IN ('election_launched','voting_closed','results_published')
      AND status IN ('queued','sending')
  `))[0];
  return Number(row?.n ?? 0);
}

export const pauseOutbox = (electionId: string) =>
  getDb().update(messageOutbox).set({ status: 'paused' }).where(and(eq(messageOutbox.electionId, electionId), eq(messageOutbox.status, 'queued')));
export const resumeOutbox = (electionId: string) =>
  getDb().update(messageOutbox).set({ status: 'queued' }).where(and(eq(messageOutbox.electionId, electionId), eq(messageOutbox.status, 'paused')));
export const retryFailed = (electionId: string) =>
  getDb().update(messageOutbox).set({ status: 'queued', attempts: 0, scheduledFor: new Date() }).where(and(eq(messageOutbox.electionId, electionId), eq(messageOutbox.status, 'failed')));

/** Estimated completion: days needed at today's bulk budget. */
export function estimateDays(queued: number, perDay: number): number {
  return perDay > 0 ? Math.ceil(queued / perDay) : Infinity;
}
export { MAX_ATTEMPTS, appUrl };
