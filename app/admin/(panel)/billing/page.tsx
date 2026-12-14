import { asc, eq, inArray, sql } from 'drizzle-orm';
import { BillingCheckoutForm } from '@/components/BillingCheckoutForm';
import { requireAdminPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { electionEntitlements, electionOrders, paymentTransactions } from '@/lib/db/schema';
import { startElectionEntitlementCheckout, billingOrganisationsForUser } from '@/lib/actions/billing';
import { electionEntitlementPrice, formatMoney } from '@/lib/payments/pricing';

export const metadata = { title: 'Billing' };

export default async function BillingPage() {
  const user = await requireAdminPage();
  const canManageBilling = user.role === 'super_admin' || user.role === 'system_admin';
  if (!canManageBilling) return <div className="card"><h1 className="text-xl font-bold">Billing</h1><p className="hint mt-2">Billing is available to your organisation’s System Admin.</p></div>;

  const db = getDb();
  const orgs = await billingOrganisationsForUser(user.id, user.role);
  const orgIds = orgs.map((org) => org.id);
  const [orders, credits] = orgIds.length ? await Promise.all([
    db.select({ id: electionOrders.id, organisationId: electionOrders.organisationId, amountMinor: electionOrders.amountMinor, currency: electionOrders.currency, paymentMethod: electionOrders.paymentMethod, status: electionOrders.status, createdAt: electionOrders.createdAt, reference: paymentTransactions.providerReference, paymentStatus: paymentTransactions.status })
      .from(electionOrders).leftJoin(paymentTransactions, eq(paymentTransactions.orderId, electionOrders.id)).where(inArray(electionOrders.organisationId, orgIds)).orderBy(asc(electionOrders.createdAt)),
    db.select({ organisationId: electionEntitlements.organisationId, status: electionEntitlements.status, count: sql<number>`count(*)::int` }).from(electionEntitlements)
      .where(inArray(electionEntitlements.organisationId, orgIds)).groupBy(electionEntitlements.organisationId, electionEntitlements.status),
  ]) : [[], []];
  const price = electionEntitlementPrice();

  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold tracking-tight text-slate-900">Billing</h1><p className="mt-1 text-sm text-slate-600">Purchase and track election entitlements for your organisation.</p></header>
    {!price && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Online purchase is not available yet. BallotBox has not configured the entitlement price and currency.</p>}
    {orgs.length === 0 ? <p className="card text-sm text-slate-600">No active organisations are assigned to your account.</p> : orgs.map((org) => {
      const summary = credits.filter((credit) => credit.organisationId === org.id);
      const available = summary.find((credit) => credit.status === 'available')?.count ?? 0;
      const reserved = summary.find((credit) => credit.status === 'reserved')?.count ?? 0;
      const consumed = summary.find((credit) => credit.status === 'consumed')?.count ?? 0;
      const orgOrders = orders.filter((order) => order.organisationId === org.id);
      return <section className="card" key={org.id}>
        <h2 className="text-lg font-bold text-slate-900">{org.name}</h2>
        {price && <p className="mt-1 text-sm text-slate-600">One real-election entitlement: <strong>{formatMoney(price.amountMinor, price.currency)}</strong></p>}
        <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
          <div className="rounded-lg bg-emerald-50 p-3"><dt className="text-emerald-800">Available</dt><dd className="mt-1 text-xl font-bold text-emerald-950">{available}</dd></div>
          <div className="rounded-lg bg-indigo-50 p-3"><dt className="text-indigo-800">In use</dt><dd className="mt-1 text-xl font-bold text-indigo-950">{reserved}</dd></div>
          <div className="rounded-lg bg-slate-100 p-3"><dt className="text-slate-600">Used</dt><dd className="mt-1 text-xl font-bold text-slate-900">{consumed}</dd></div>
        </dl>
        <BillingCheckoutForm action={startElectionEntitlementCheckout} organisationId={org.id} email={user.email} disabled={!price} />
        <div className="mt-6 border-t border-slate-100 pt-4">
          <h3 className="text-sm font-semibold text-slate-800">Order history</h3>
          {orgOrders.length === 0 ? <p className="hint mt-2">No orders yet.</p> : <ul className="mt-2 divide-y divide-slate-100">
            {orgOrders.map((order) => <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={order.id}>
              <span>{formatMoney(order.amountMinor, order.currency)} · {order.paymentMethod === 'paystack' ? 'Paystack' : order.paymentMethod} · {order.createdAt.toLocaleString()}</span>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{order.status === 'paid' ? 'Paid' : order.paymentStatus === 'rejected' ? 'Checkout failed' : 'Awaiting payment'}</span>
            </li>)}
          </ul>}
        </div>
      </section>;
    })}
  </div>;
}
