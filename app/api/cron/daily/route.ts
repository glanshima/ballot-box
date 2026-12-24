import { timingSafeEqual } from 'node:crypto';
import { and, eq, lte, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit';
import { getDb } from '@/lib/db/client';
import { getElection } from '@/lib/db/queries';
import { elections } from '@/lib/db/schema';
import { revokeCodeGrants } from '@/lib/grants';
import { drainOutbox, queueLifecycleEmailNotice } from '@/lib/messaging/outbox';
import { purgeExpiredOtps } from '@/lib/vote-claim';
import { drainBillingNotices } from '@/lib/payments/notices';
import { reconcileBillingRefunds } from '@/lib/payments/refund-reconciliation';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Once-a-day backup + housekeeping (Vercel Hobby allows nothing more frequent). Nothing time-critical
 * depends on it: castVote and results use the DB clock on every request (effectiveStatus).
 * An external scheduler may call this same endpoint every 5-15 minutes with the same secret.
 */
export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const db = getDb();

  // 1. Persist status transitions (housekeeping only).
  const closed = await db
    .update(elections)
    .set({ status: 'closed' })
    .where(and(eq(elections.status, 'open'), lte(elections.closesAt, sql`now()`)))
    .returning({ id: elections.id });
  for (const e of closed) {
    await revokeCodeGrants(e.id);
    let emailNoticesQueued: number | null = null;
    try {
      const election = await getElection(e.id);
      emailNoticesQueued = election ? await queueLifecycleEmailNotice(election, 'voting_closed') : 0;
    } catch (error) {
      console.error('[cron] voting-closed email notice could not be queued:', error instanceof Error ? error.message : 'unknown error');
    }
    await logAudit({ actor: 'cron', action: 'election.auto_close', electionId: e.id, meta: { emailNoticesQueued } });
  }

  // 2. Purge: OTP rows (expired, or older than an hour regardless), old finished outbox rows, stale grants.
  await purgeExpiredOtps();
  await db.execute(sql`DELETE FROM vote_claim_otps WHERE created_at < now() - interval '1 hour'`);
  await db.execute(sql`DELETE FROM message_outbox WHERE type = 'otp' AND created_at < now() - interval '1 hour'`);
  await db.execute(sql`DELETE FROM message_outbox WHERE status IN ('sent','failed','expired') AND created_at < now() - interval '30 days'`);
  await db.execute(sql`DELETE FROM message_daily_stats WHERE day < CURRENT_DATE - 60`);

  // 3. Backup drain of the outbox.
  const drained = await drainOutbox({ batch: 40 });
  const billingRefunds = await reconcileBillingRefunds();
  const billingNotices = await drainBillingNotices();
  return NextResponse.json({ closed: closed.length, drained, billingNotices, billingRefunds });
}
