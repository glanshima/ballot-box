import { sql } from 'drizzle-orm';
import { getDb, rowsOf } from '@/lib/db/client';
import { verifyPaystackTransaction } from './paystack';
import { queueBillingNotice } from './notices';

type PaymentMatch = {
  id: string; order_id: string; amount_minor: number; currency: string;
  order_amount_minor: number; order_currency: string;
};

/** Reverify against Paystack and idempotently settle a matching order and entitlement. */
export async function confirmPaystackPayment(reference: string): Promise<'accepted' | 'not_found' | 'mismatch' | 'verification_failed'> {
  const matches = rowsOf<PaymentMatch>(await getDb().execute(sql`
    SELECT payment.id, payment.order_id, payment.amount_minor, payment.currency,
      orders.amount_minor AS order_amount_minor, orders.currency AS order_currency
    FROM payment_transactions payment
    JOIN election_orders orders ON orders.id = payment.order_id
    WHERE payment.provider = 'paystack' AND payment.provider_reference = ${reference}
    LIMIT 1
  `));
  const payment = matches[0];
  if (!payment) return 'not_found';

  let verified;
  try { verified = await verifyPaystackTransaction(reference); }
  catch { return 'verification_failed'; }
  const amount = Number(verified.amount);
  const expected = Number(payment.amount_minor);
  if (verified.status !== 'success' || verified.reference !== reference || !Number.isSafeInteger(amount)
    || amount !== expected || expected !== Number(payment.order_amount_minor)
    || verified.currency !== payment.currency || payment.currency !== payment.order_currency) return 'mismatch';

  const result = await getDb().execute(sql`
    WITH target AS MATERIALIZED (
      SELECT payment.id, payment.order_id, orders.organisation_id
      FROM payment_transactions payment JOIN election_orders orders ON orders.id = payment.order_id
      WHERE payment.id = ${payment.id}::uuid AND payment.provider = 'paystack'
        AND payment.provider_reference = ${reference}
        AND payment.status IN ('awaiting_payment', 'confirmed')
        AND payment.amount_minor = ${amount} AND payment.currency = ${verified.currency}
        AND orders.amount_minor = ${amount} AND orders.currency = ${verified.currency}
        AND orders.status IN ('pending', 'paid')
      FOR UPDATE OF payment, orders
    ), confirmed AS (
      UPDATE payment_transactions payment
      SET status = 'confirmed', verified_at = COALESCE(payment.verified_at, now()), updated_at = now(),
        verification_metadata = payment.verification_metadata || jsonb_build_object(
          'gatewayStatus', 'success', 'paidAt', ${verified.paid_at}, 'gatewayResponse', ${verified.gateway_response}
        )
      FROM target WHERE payment.id = target.id RETURNING payment.order_id
    ), paid_order AS (
      UPDATE election_orders orders SET status = 'paid', updated_at = now()
      FROM confirmed WHERE orders.id = confirmed.order_id
      RETURNING orders.id, orders.organisation_id
    ), issued AS (
      INSERT INTO election_entitlements (organisation_id, source, order_id, status)
      SELECT organisation_id, 'purchase', id, 'available' FROM paid_order
      ON CONFLICT (order_id) DO NOTHING RETURNING id
    )
    SELECT EXISTS (SELECT 1 FROM paid_order) AS accepted
  `);
  const accepted = rowsOf<{ accepted: boolean }>(result)[0]?.accepted;
  if (accepted) await queueBillingNotice(payment.order_id, 'payment.confirmed', 'Payment confirmed', 'Your payment was confirmed and your election entitlement is available.');
  return accepted ? 'accepted' : 'mismatch';
}
