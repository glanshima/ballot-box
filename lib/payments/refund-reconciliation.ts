import { sql } from 'drizzle-orm';
import { getDb, rowsOf } from '@/lib/db/client';
import { logAudit } from '@/lib/audit';
import { queueBillingNotice } from './notices';
import { fetchRefund } from './refunds';

type Actor = { id?: string; email: string };

export async function completeBillingRefund(orderId: string, actor: Actor, manualReceipt?: string) {
  const result = rowsOf<{ organisation_id: string }>(await getDb().execute(sql`
    WITH target AS MATERIALIZED (
      SELECT r.id, o.id AS order_id, o.organisation_id
      FROM billing_refunds r JOIN election_orders o ON o.id = r.order_id
      JOIN election_entitlements e ON e.order_id = o.id
      WHERE o.id = ${orderId}::uuid AND r.status IN ('requested','processing')
        AND e.status = 'refund_pending' AND o.status = 'paid' FOR UPDATE OF r, o, e
    ), refund AS (
      UPDATE billing_refunds r SET status = 'completed', updated_at = now()
      FROM target t WHERE r.id = t.id RETURNING r.order_id
    ), credit AS (
      UPDATE election_entitlements e SET status = 'refunded', updated_at = now()
      FROM refund r WHERE e.order_id = r.order_id RETURNING e.id
    ), payment AS (
      UPDATE payment_transactions p SET status = 'refunded', updated_at = now(),
        verification_metadata = p.verification_metadata || jsonb_build_object('refundReceipt', ${manualReceipt ?? null}::text)
      FROM refund r WHERE p.order_id = r.order_id RETURNING p.id
    ), changed AS (
      UPDATE election_orders o SET status = 'refunded', updated_at = now()
      FROM refund r WHERE o.id = r.order_id RETURNING o.organisation_id
    ) SELECT organisation_id FROM changed
  `));
  if (!result[0]) return false;
  await queueBillingNotice(orderId, 'refund.complete', 'Refund completed', 'Your election entitlement payment has been refunded.');
  await logAudit({ actor: actor.email, actorId: actor.id, action: 'billing.refund.complete', organisationId: result[0].organisation_id, targetType: 'billing', targetId: orderId, meta: { manualReceipt: manualReceipt ?? null } });
  return true;
}

export async function failBillingRefund(orderId: string) {
  await getDb().execute(sql`
    WITH r AS (UPDATE billing_refunds SET status = 'failed', updated_at = now()
      WHERE order_id = ${orderId}::uuid AND status IN ('requested','processing') RETURNING order_id)
    UPDATE election_entitlements e SET status = 'available', updated_at = now()
    FROM r WHERE e.order_id = r.order_id AND e.status = 'refund_pending'
  `);
  await queueBillingNotice(orderId, 'refund.failed', 'Refund could not be completed', 'Your refund could not be completed. Please contact BallotBox support.');
}

/** Refresh existing requests without initiating any refunds. */
export async function reconcileBillingRefunds() {
  const pending = rowsOf<{ order_id: string; reference: string; amount_minor: number; currency: string }>(await getDb().execute(sql`
    SELECT r.order_id, r.reference, o.amount_minor, o.currency
    FROM billing_refunds r JOIN election_orders o ON o.id = r.order_id
    WHERE r.status IN ('requested','processing') AND o.payment_method = 'paystack'
    ORDER BY r.updated_at LIMIT 10
  `));
  const results = await Promise.allSettled(pending.map(async row => {
    try {
      const remote = await fetchRefund(row.reference);
      if (!remote || remote.amount !== row.amount_minor || remote.currency !== row.currency) return false;
      if (remote.status === 'processed') return await completeBillingRefund(row.order_id, { email: 'billing reconciliation' });
      if (remote.status === 'failed' || remote.status === 'rejected') await failBillingRefund(row.order_id);
      return false;
    } finally {
      await getDb().execute(sql`UPDATE billing_refunds SET updated_at = now() WHERE reference = ${row.reference} AND status IN ('requested','processing')`);
    }
  }));
  return { checked: pending.length, completed: results.filter(r => r.status === 'fulfilled' && r.value).length };
}
