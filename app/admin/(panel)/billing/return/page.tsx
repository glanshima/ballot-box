import Link from 'next/link';
import { and, eq } from 'drizzle-orm';
import { requireAdminPage, hasOrganisationPermission } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { electionOrders, paymentTransactions } from '@/lib/db/schema';
import { confirmPaystackPayment } from '@/lib/payments/confirm';

export const metadata = { title: 'Payment status' };

export default async function BillingReturnPage({ searchParams }: { searchParams: Promise<{ reference?: string }> }) {
  const user = await requireAdminPage();
  const reference = (await searchParams).reference?.trim() ?? '';
  let state: 'paid' | 'pending' | 'failed' | 'unavailable' = 'unavailable';
  if (/^[A-Za-z0-9._=-]{8,100}$/.test(reference)) {
    const [row] = await getDb().select({ orderStatus: electionOrders.status, paymentStatus: paymentTransactions.status, organisationId: electionOrders.organisationId })
      .from(paymentTransactions).innerJoin(electionOrders, eq(paymentTransactions.orderId, electionOrders.id))
      .where(and(eq(paymentTransactions.provider, 'paystack'), eq(paymentTransactions.providerReference, reference))).limit(1);
    if (row && (user.role === 'super_admin' || await hasOrganisationPermission(user, row.organisationId, 'organisation.payments.manage'))) {
      state = row.orderStatus === 'paid' ? 'paid' : row.paymentStatus === 'rejected' ? 'failed' : 'pending';
      if (state === 'pending') {
        const result = await confirmPaystackPayment(reference);
        if (result === 'accepted') state = 'paid';
        else if (result === 'mismatch') state = 'failed';
      }
    }
  }
  const content = {
    paid: { title: 'Payment confirmed', body: 'Your election entitlement is ready to use.' },
    pending: { title: 'Payment is being confirmed', body: 'Paystack has returned you to BallotBox. The entitlement will appear after payment verification completes. You can refresh Billing in a moment.' },
    failed: { title: 'Checkout could not be completed', body: 'No entitlement was issued for this checkout. Return to Billing to try again.' },
    unavailable: { title: 'Payment status unavailable', body: 'We could not find this payment or you do not have access to it.' },
  }[state];
  return <section className="card mx-auto max-w-xl text-center">
    <h1 className="text-xl font-bold text-slate-900">{content.title}</h1>
    <p className="mt-2 text-sm text-slate-600">{content.body}</p>
    <Link className="btn btn-primary mt-5" href="/admin/billing">Return to Billing</Link>
  </section>;
}
