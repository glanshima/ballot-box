import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { getDb, rowsOf } from '@/lib/db/client';
import { verifyPaystackTransaction, verifyPaystackWebhookSignature } from '@/lib/payments/paystack';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type PaystackEvent = {
  event?: string;
  data?: { reference?: string };
};

type PaymentMatch = {
  id: string;
  order_id: string;
  amount_minor: number;
  currency: string;
  order_amount_minor: number;
  order_currency: string;
  order_status: string;
  organisation_id: string;
};

/**
 * Paystack webhook receiver. Never trusts the webhook payload as proof of payment:
 * the signature is checked against the raw body and the transaction is re-verified
 * directly with Paystack before a paid order can issue an entitlement.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-paystack-signature')
    ?? request.headers.get('paystack-signature');
  const validSignature = verifyPaystackWebhookSignature(rawBody, signature, {
    secretKey: process.env.PAYSTACK_SECRET_KEY,
    signingSecret: process.env.PAYSTACK_WEBHOOK_SECRET,
  });
  if (!validSignature) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
  }

  let event: PaystackEvent;
  try {
    event = JSON.parse(rawBody) as PaystackEvent;
  } catch {
    return NextResponse.json({ error: 'Invalid webhook payload.' }, { status: 400 });
  }

  if (event.event !== 'charge.success' || !event.data?.reference) {
    return NextResponse.json({ received: true, ignored: true });
  }

  const reference = event.data.reference;
  const db = getDb();
  const matches = rowsOf<PaymentMatch>(await db.execute(sql`
    SELECT
      payment.id,
      payment.order_id,
      payment.amount_minor,
      payment.currency,
      orders.amount_minor AS order_amount_minor,
      orders.currency AS order_currency,
      orders.status AS order_status,
      orders.organisation_id
    FROM payment_transactions payment
    JOIN election_orders orders ON orders.id = payment.order_id
    WHERE payment.provider = 'paystack'
      AND payment.provider_reference = ${reference}
    LIMIT 1
  `));
  const payment = matches[0];
  if (!payment) {
    // A transient webhook-before-commit race can be retried by Paystack.
    return NextResponse.json({ error: 'Payment reference not found.' }, { status: 404 });
  }

  let verified;
  try {
    verified = await verifyPaystackTransaction(reference);
  } catch {
    return NextResponse.json({ error: 'Could not verify payment with Paystack.' }, { status: 502 });
  }

  const verifiedAmount = Number(verified.amount);
  const expectedAmount = Number(payment.amount_minor);
  if (
    verified.status !== 'success'
    || verified.reference !== reference
    || !Number.isSafeInteger(verifiedAmount)
    || verifiedAmount !== expectedAmount
    || expectedAmount !== Number(payment.order_amount_minor)
    || verified.currency !== payment.currency
    || payment.currency !== payment.order_currency
  ) {
    return NextResponse.json({ error: 'Verified payment does not match the order.' }, { status: 409 });
  }

  // One idempotent SQL statement: only an awaiting Paystack attempt for the exact
  // immutable order amount/currency can mark the order paid and issue one credit.
  const result = await db.execute(sql`
    WITH target AS MATERIALIZED (
      SELECT payment.id, payment.order_id, orders.organisation_id
      FROM payment_transactions payment
      JOIN election_orders orders ON orders.id = payment.order_id
      WHERE payment.id = ${payment.id}::uuid
        AND payment.provider = 'paystack'
        AND payment.provider_reference = ${reference}
        AND payment.status IN ('awaiting_payment', 'confirmed')
        AND payment.amount_minor = ${verifiedAmount}
        AND payment.currency = ${verified.currency}
        AND orders.amount_minor = ${verifiedAmount}
        AND orders.currency = ${verified.currency}
        AND orders.status IN ('pending', 'paid')
      FOR UPDATE OF payment, orders
    ), confirmed AS (
      UPDATE payment_transactions payment
      SET status = 'confirmed', verified_at = COALESCE(payment.verified_at, now()),
          updated_at = now(),
          verification_metadata = payment.verification_metadata || jsonb_build_object(
            'gatewayStatus', 'success',
            'paidAt', ${verified.paid_at},
            'gatewayResponse', ${verified.gateway_response}
          )
      FROM target
      WHERE payment.id = target.id
      RETURNING payment.order_id
    ), paid_order AS (
      UPDATE election_orders orders
      SET status = 'paid', updated_at = now()
      FROM confirmed
      WHERE orders.id = confirmed.order_id
      RETURNING orders.id, orders.organisation_id
    ), issued AS (
      INSERT INTO election_entitlements (organisation_id, source, order_id, status)
      SELECT organisation_id, 'purchase', id, 'available'
      FROM paid_order
      ON CONFLICT (order_id) DO NOTHING
      RETURNING id
    )
    SELECT
      EXISTS (SELECT 1 FROM paid_order) AS accepted,
      EXISTS (SELECT 1 FROM issued) AS entitlement_issued
  `);
  const accepted = rowsOf<{ accepted: boolean; entitlement_issued: boolean }>(result)[0];
  if (!accepted?.accepted) {
    return NextResponse.json({ error: 'Payment could not be applied to this order.' }, { status: 409 });
  }

  return NextResponse.json({
    received: true,
    accepted: true,
    entitlementIssued: accepted.entitlement_issued,
  });
}
