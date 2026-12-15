import { NextResponse } from 'next/server';
import { confirmPaystackPayment } from '@/lib/payments/confirm';
import { verifyPaystackWebhookSignature } from '@/lib/payments/paystack';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type PaystackEvent = {
  event?: string;
  data?: { reference?: string };
};

/**
 * Paystack webhook receiver. Never trusts the webhook payload as proof of payment:
 * the signature is checked against the raw body and the transaction is re-verified
 * directly with Paystack before a paid order can issue an entitlement.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get('paystack-signature')
    ?? request.headers.get('x-paystack-signature');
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

  const result = await confirmPaystackPayment(event.data.reference);
  if (result === 'not_found') return NextResponse.json({ error: 'Payment reference not found.' }, { status: 404 });
  if (result === 'verification_failed') return NextResponse.json({ error: 'Could not verify payment with Paystack.' }, { status: 502 });
  if (result !== 'accepted') return NextResponse.json({ error: 'Verified payment does not match the order.' }, { status: 409 });
  return NextResponse.json({ received: true, accepted: true });
}
