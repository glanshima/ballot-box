import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { BillingCheckoutForm } from '@/components/BillingCheckoutForm';
import { HelpTip } from '@/components/HelpTip';
import { hasPlatformPermission, requireAdminPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { admins, auditLog, billingPlans, electionEntitlements, electionOrders, organisations, paymentTransactions } from '@/lib/db/schema';
import { startElectionEntitlementCheckout } from '@/lib/actions/billing';
import { billingOrganisationsForSystemAdmin } from '@/lib/payments/queries';
import { getActiveBillingPlans, getBillingSettings } from '@/lib/payments/settings';
import { billingRefunds } from '@/lib/db/schema';
import { ManualBillingForm } from '@/components/ManualBillingForm';
import { EvidenceResubmissionForm } from '@/components/EvidenceResubmissionForm';
import { PlatformBillingControls } from '@/components/PlatformBillingControls';
import { formatMoney } from '@/lib/payments/pricing';

export const metadata = { title: 'Billing' };

/** Log safe PostgreSQL diagnostics for individual Platform Billing queries. */
async function diagnoseBillingQuery<T>(queryName: string, query: PromiseLike<T> | Promise<T>): Promise<T> {
  try {
    return await query;
  } catch (error) {
    const dbError = error as Record<string, unknown>;
    const cause = dbError.cause && typeof dbError.cause === 'object'
      ? dbError.cause as Record<string, unknown>
      : {};
    const field = (name: string) => {
      const value = dbError[name] ?? cause[name];
      return typeof value === 'string' || typeof value === 'number' ? value : null;
    };
    const diagnostic = {
      event: 'billing.database_query_failed',
      referenceId: randomUUID(),
      queryName,
      deploymentEnvironment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'unknown',
      errorName: typeof dbError.name === 'string' ? dbError.name : 'UnknownError',
      code: field('code'),
      table: field('table'),
      column: field('column'),
      constraint: field('constraint'),
      schema: field('schema'),
      position: field('position'),
    };
    console.error('[billing-db-diagnostic]', JSON.stringify(diagnostic));
    throw error;
  }
}

export default async function BillingPage() {
  const user = await requireAdminPage();
  const platformBillingAccess = user.role === 'super_admin' || (user.role === 'platform_staff' && (await hasPlatformPermission(user, 'platform.billing.view') || await hasPlatformPermission(user, 'platform.billing.finance_review') || await hasPlatformPermission(user, 'platform.billing.final_decision')));
  if (platformBillingAccess) {
    const canView = await hasPlatformPermission(user, 'platform.billing.view') || await hasPlatformPermission(user, 'platform.billing.finance_review') || await hasPlatformPermission(user, 'platform.billing.final_decision');
    if (!canView) redirect('/admin');
    return <PlatformBilling adminId={user.id} isAdministrator={user.role === 'super_admin'} canFinanceReview={await hasPlatformPermission(user, 'platform.billing.finance_review')} canFinalDecision={await hasPlatformPermission(user, 'platform.billing.final_decision')} />;
  }
  if (surface === 'denied') redirect('/admin');

  const db = getDb();
  const orgs = await billingOrganisationsForSystemAdmin(user);
  const orgIds = orgs.map((org) => org.id);
  if (orgIds.length === 0) redirect('/admin');
  const [orders, credits] = orgIds.length ? await Promise.all([
    db.select({ id: electionOrders.id, organisationId: electionOrders.organisationId, amountMinor: electionOrders.amountMinor, currency: electionOrders.currency, paymentMethod: electionOrders.paymentMethod, status: electionOrders.status, createdAt: electionOrders.createdAt, reference: paymentTransactions.providerReference, paymentStatus: paymentTransactions.status, needsEvidenceResubmission: sql<boolean>`EXISTS (SELECT 1 FROM billing_manual_payment_recommendations r WHERE r.payment_id = payment_transactions.id AND r.recommendation = 'more_information' AND r.review_round = (SELECT max(r2.review_round) FROM billing_manual_payment_recommendations r2 WHERE r2.payment_id = payment_transactions.id))` })
      .from(electionOrders).leftJoin(paymentTransactions, eq(paymentTransactions.orderId, electionOrders.id)).where(inArray(electionOrders.organisationId, orgIds)).orderBy(desc(paymentTransactions.createdAt), desc(electionOrders.createdAt)),
    db.select({ organisationId: electionEntitlements.organisationId, status: electionEntitlements.status, count: sql<number>`count(*)::int` }).from(electionEntitlements)
      .where(inArray(electionEntitlements.organisationId, orgIds)).groupBy(electionEntitlements.organisationId, electionEntitlements.status),
  ]) : [[], []];
  const [price, plans] = await Promise.all([getBillingSettings(), getActiveBillingPlans()]);

  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold tracking-tight text-slate-900">Organisation Billing</h1><p className="mt-1 text-sm text-slate-600">Purchase and track election entitlements for your assigned organisation{orgs.length === 1 ? '' : 's'}.</p></header>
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
        <BillingCheckoutForm action={startElectionEntitlementCheckout} organisationId={org.id} email={user.email} plans={plans.map((plan) => ({ id: plan.id, name: plan.name, amountMinor: plan.amountMinor, currency: plan.currency }))} disabled={plans.length === 0} />
        <ManualBillingForm organisationId={org.id} bank={price?.bankInstructions ?? null} cash={price?.cashInstructions ?? null} plans={plans.map((plan) => ({ id: plan.id, name: plan.name, amountMinor: plan.amountMinor, currency: plan.currency }))} />
        <div className="mt-6 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-2"><h3 className="text-sm font-semibold text-slate-800">Order and payment history</h3><HelpTip label="Order and payment history">An order is the organisation’s entitlement purchase request; the payment status records the payment review. Awaiting Verification means the receipt is under review. If a status looks out of date, refresh the page and check the latest order history before submitting another payment or receipt.</HelpTip></div>
          {orgOrders.length === 0 ? <p className="hint mt-2">No orders yet.</p> : <ul className="mt-2 divide-y divide-slate-100">
            {orgOrders.map((order) => <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={order.id}>
              <span>{formatMoney(order.amountMinor, order.currency)} · {order.paymentMethod.replaceAll('_', ' ')} · {order.createdAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}{order.reference && <> · Ref <code>{order.reference}</code></>}</span>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{order.paymentStatus === 'confirmed' || order.status === 'paid' ? 'Verified' : order.paymentStatus === 'rejected' || order.status === 'failed' ? 'Rejected' : order.paymentStatus === 'awaiting_verification' ? 'Awaiting Verification' : 'Awaiting Payment'}</span>
              {order.needsEvidenceResubmission && <div className="basis-full pt-2"><EvidenceResubmissionForm organisationId={org.id} orderId={order.id} method={order.paymentMethod} amountMinor={order.amountMinor} currency={order.currency} /></div>}
            </li>)}
          </ul>}
        </div>
      </section>;
    })}
  </div>;
}

async function PlatformBilling({ adminId, isAdministrator, canFinanceReview, canFinalDecision }: { adminId: string; isAdministrator: boolean; canFinanceReview: boolean; canFinalDecision: boolean }) {
  const db = getDb();
  const [orgs, orders, orderCounts, entitlementCounts, credits, audit] = await Promise.all([
    isAdministrator ? diagnoseBillingQuery('platform.organisations', db.select({ id: organisations.id, name: organisations.name, status: organisations.status }).from(organisations).orderBy(asc(organisations.name))) : Promise.resolve([]),
    diagnoseBillingQuery('platform.payment_orders', db.select({
      id: electionOrders.id, organisationId: electionOrders.organisationId, organisationName: organisations.name,
      amountMinor: electionOrders.amountMinor, currency: electionOrders.currency, paymentMethod: electionOrders.paymentMethod,
      orderStatus: electionOrders.status, createdAt: electionOrders.createdAt, reference: paymentTransactions.providerReference,
      paymentAmountMinor: paymentTransactions.amountMinor, provider: paymentTransactions.provider,
      paymentStatus: paymentTransactions.status, entitlementStatus: electionEntitlements.status,
      receiptId: sql<string | null>`(SELECT r.id FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      extractedReference: sql<string | null>`(SELECT r.extracted_reference FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      extractedAmount: sql<string | null>`(SELECT r.extracted_amount FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      extractedAmountLabel: sql<string | null>`(SELECT r.extracted_amount_label FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      extractedAmountRaw: sql<string | null>`(SELECT r.extracted_amount_raw FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      extractedAmountEvidence: sql<string | null>`(SELECT r.extracted_amount_evidence FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      extractionStatus: sql<string | null>`(SELECT r.extraction_status FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      referenceSource: sql<string | null>`(SELECT r.reference_source FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      amountSource: sql<string | null>`(SELECT r.amount_source FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      receiptUploadedAt: sql<Date | null>`(SELECT r.created_at FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      receiptOcrText: sql<string | null>`(SELECT r.ocr_text FROM billing_receipts r WHERE r.order_id = election_orders.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1)`,
      submittedAt: paymentTransactions.createdAt, submittedByName: admins.name, submittedByEmail: admins.email,
      firstViewedAt: sql<Date | null>`(SELECT v.first_viewed_at FROM billing_manual_payment_views v
        WHERE v.payment_id = payment_transactions.id AND v.admin_id = ${adminId}::uuid LIMIT 1)`,
      isNewForAdmin: sql<boolean>`payment_transactions.status = 'awaiting_verification' AND NOT EXISTS (
        SELECT 1 FROM billing_manual_payment_views v
        WHERE v.payment_id = payment_transactions.id AND v.admin_id = ${adminId}::uuid
      )`,
      approvalCount: sql<number>`(SELECT count(*)::int FROM billing_manual_payment_approvals a WHERE a.payment_id = payment_transactions.id)`,
      financeRecommendation: sql<string | null>`(SELECT r.recommendation FROM billing_manual_payment_recommendations r WHERE r.payment_id = payment_transactions.id ORDER BY r.review_round DESC LIMIT 1)`,
      financeNote: sql<string | null>`(SELECT r.note FROM billing_manual_payment_recommendations r WHERE r.payment_id = payment_transactions.id ORDER BY r.review_round DESC LIMIT 1)`,
      financeReviewer: sql<string | null>`(SELECT a.name FROM billing_manual_payment_recommendations r JOIN admins a ON a.id = r.reviewer_admin_id WHERE r.payment_id = payment_transactions.id ORDER BY r.created_at DESC LIMIT 1)`,
      financeReviewedAt: sql<Date | null>`(SELECT r.created_at FROM billing_manual_payment_recommendations r WHERE r.payment_id = payment_transactions.id ORDER BY r.created_at DESC LIMIT 1)`,
      financeReviewRound: sql<number | null>`(SELECT r.review_round FROM billing_manual_payment_recommendations r WHERE r.payment_id = payment_transactions.id ORDER BY r.review_round DESC LIMIT 1)`,
      financeEvidenceReceiptId: sql<string | null>`(SELECT r.evidence_receipt_id FROM billing_manual_payment_recommendations r WHERE r.payment_id = payment_transactions.id ORDER BY r.review_round DESC LIMIT 1)`,
      financeReviewHistory: sql<Array<{ round: number; recommendation: string; reviewer: string; note: string; createdAt: string; evidenceReceiptId: string }>>`COALESCE((SELECT jsonb_agg(jsonb_build_object('round', r.review_round, 'recommendation', r.recommendation, 'reviewer', a.name, 'note', r.note, 'createdAt', r.created_at::text, 'evidenceReceiptId', r.evidence_receipt_id) ORDER BY r.review_round) FROM billing_manual_payment_recommendations r JOIN admins a ON a.id = r.reviewer_admin_id WHERE r.payment_id = payment_transactions.id), '[]'::jsonb)`,
      finalDecision: sql<string | null>`(SELECT d.decision FROM billing_manual_payment_final_decisions d WHERE d.payment_id = payment_transactions.id LIMIT 1)`,

      reviewerNames: sql<string[]>`ARRAY(SELECT a.name FROM billing_manual_payment_approvals m JOIN admins a ON a.id = m.reviewer_admin_id WHERE m.payment_id = payment_transactions.id ORDER BY m.created_at)`,
      reviewHistory: sql<Array<{ actor: string; eventType: string; verifiedAmountMinor: number | null; note: string; createdAt: string }>>`COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'actor', COALESCE(a.name, 'Unknown reviewer'), 'eventType', e.event_type,
          'verifiedAmountMinor', e.verified_amount_minor, 'note', e.note, 'createdAt', e.created_at::text
        ) ORDER BY e.created_at)
        FROM billing_manual_payment_review_events e
        LEFT JOIN admins a ON a.id = e.actor_admin_id
        WHERE e.payment_id = payment_transactions.id
      ), '[]'::jsonb)`,
      verifiedAt: paymentTransactions.verifiedAt,
    })
      .from(electionOrders).innerJoin(organisations, eq(electionOrders.organisationId, organisations.id))
      .leftJoin(paymentTransactions, eq(paymentTransactions.orderId, electionOrders.id))
      .leftJoin(electionEntitlements, eq(electionEntitlements.orderId, electionOrders.id))
      .leftJoin(admins, eq(paymentTransactions.submittedByAdminId, admins.id))
      .where(isAdministrator ? undefined : and(eq(paymentTransactions.status, 'awaiting_verification'), inArray(paymentTransactions.provider, ['bank_transfer', 'cash'])))
      .orderBy(desc(electionOrders.createdAt))),
    isAdministrator ? diagnoseBillingQuery('platform.order_counts', db.select({ status: electionOrders.status, count: sql<number>`count(*)::int` }).from(electionOrders).groupBy(electionOrders.status)) : Promise.resolve([]),
    isAdministrator ? diagnoseBillingQuery('platform.entitlement_counts', db.select({ organisationId: electionEntitlements.organisationId, source: electionEntitlements.source, status: electionEntitlements.status, count: sql<number>`count(*)::int` }).from(electionEntitlements).groupBy(electionEntitlements.organisationId, electionEntitlements.source, electionEntitlements.status)) : Promise.resolve([]),
    isAdministrator ? diagnoseBillingQuery('platform.entitlement_history', db.select({ id: electionEntitlements.id, organisationId: electionEntitlements.organisationId, source: electionEntitlements.source, status: electionEntitlements.status, issuedAt: electionEntitlements.issuedAt, orderId: electionEntitlements.orderId, organisationName: organisations.name })
      .from(electionEntitlements).innerJoin(organisations, eq(electionEntitlements.organisationId, organisations.id)).orderBy(desc(electionEntitlements.issuedAt))) : Promise.resolve([]),
    isAdministrator ? diagnoseBillingQuery('platform.billing_audit', db.select({ actor: auditLog.actor, action: auditLog.action, organisationId: auditLog.organisationId, targetId: auditLog.targetId, createdAt: auditLog.createdAt })
      .from(auditLog).where(sql`${auditLog.action} LIKE 'billing.%'`).orderBy(desc(auditLog.createdAt)).limit(100)) : Promise.resolve([]),
  ]);
  const countEntitlements = (status: string) => entitlementCounts.reduce((sum, row) => sum + (row.status === status ? row.count : 0), 0);
  const [settings, refunds, plans] = await Promise.all([
    isAdministrator ? diagnoseBillingQuery('platform.billing_settings', getBillingSettings()) : Promise.resolve(null),
    isAdministrator ? diagnoseBillingQuery('platform.refunds', db.select().from(billingRefunds)) : Promise.resolve([]),
    isAdministrator ? diagnoseBillingQuery('platform.plans', db.select().from(billingPlans).orderBy(asc(billingPlans.sortOrder), asc(billingPlans.name))) : Promise.resolve([]),
  ]);
  const available = countEntitlements('available');
  const reserved = countEntitlements('reserved');
  const consumed = countEntitlements('consumed');
  const paid = orderCounts.find((row) => row.status === 'paid')?.count ?? 0;
  const pending = orderCounts.find((row) => row.status === 'pending')?.count ?? 0;

  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold tracking-tight text-slate-900">{isAdministrator ? 'Platform Billing' : 'Finance Review'}</h1><p className="mt-1 text-sm text-slate-600">{isAdministrator ? 'Manage platform billing, review Finance recommendations, and make final payment decisions.' : 'Review incoming manual payment requests and record Finance recommendations for the Administrator.'}</p></header>
    {isAdministrator && <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {[['Organisations', orgs.length], ['Paid orders', paid], ['Pending orders', pending], ['Available credits', available], ['Reserved / consumed', `${reserved} / ${consumed}`]].map(([label, value]) => <div key={label} className="card p-4"><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 text-xl font-bold text-slate-900">{value}</dd></div>)}
    </dl>}

    {isAdministrator && <section className="card overflow-x-auto">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold text-slate-900">Organisations and entitlement balances</h2><HelpTip label="Organisation entitlement balances">Shows the available, reserved and consumed election entitlements for each organisation. A reserved entitlement is committed to an election and should not be treated as available for another election.</HelpTip></div>
      <table className="mt-3 w-full min-w-[640px] text-left text-sm">
        <thead><tr className="border-b text-xs text-slate-500"><th className="py-2 pr-3">Organisation</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Available</th><th className="py-2 pr-3">Reserved</th><th className="py-2 pr-3">Consumed</th><th className="py-2">Entitlement sources</th></tr></thead>
        <tbody>{orgs.map((org) => {
          const rows = entitlementCounts.filter((credit) => credit.organisationId === org.id);
          const count = (status: string) => rows.filter((credit) => credit.status === status).reduce((sum, credit) => sum + credit.count, 0);
          const sources = [...new Set(rows.map((credit) => credit.source))].join(', ') || '—';
          return <tr key={org.id} className="border-b border-slate-100"><td className="py-2 pr-3 font-medium"><a className="text-indigo-700 underline" href={`#billing-${org.id}`}>{org.name}</a></td><td className="py-2 pr-3">{org.status}</td><td className="py-2 pr-3">{count('available')}</td><td className="py-2 pr-3">{count('reserved')}</td><td className="py-2 pr-3">{count('consumed')}</td><td className="py-2">{sources}</td></tr>;
        })}</tbody>
      </table>
      {orgs.length === 0 && <p className="hint mt-3">No organisations found.</p>}
      <div className="mt-4 space-y-2">{orgs.map((org) => <details id={`billing-${org.id}`} key={org.id} className="rounded-lg border border-slate-200 px-3 py-2">
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">{org.name} billing record</summary>
        <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Orders</h3>
        {orders.filter((order) => order.organisationId === org.id).length === 0 ? <p className="hint mt-1">No orders recorded.</p> : <ul className="divide-y divide-slate-100">{orders.filter((order) => order.organisationId === org.id).map((order) => <li key={order.id} className="py-2 text-sm">{formatMoney(order.amountMinor, order.currency)} · order {order.orderStatus} · payment {order.paymentStatus ?? 'not started'} · <code>{order.reference ?? '—'}</code></li>)}</ul>}
        <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Entitlements</h3>
        {credits.filter((credit) => credit.organisationId === org.id).length === 0 ? <p className="hint mt-1">No entitlements recorded.</p> : <ul className="divide-y divide-slate-100">{credits.filter((credit) => credit.organisationId === org.id).map((credit) => <li key={credit.id} className="py-2 text-sm">{credit.source} · {credit.status} · order <code>{credit.orderId ?? '—'}</code> · {credit.issuedAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}</li>)}</ul>}
      </details>)}</div>
    </section>}

    {isAdministrator && <section className="card overflow-x-auto">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold text-slate-900">Orders and payment transactions</h2><HelpTip label="Orders and payment transactions">Orders represent the organisation’s purchase request; transactions record individual payment attempts. Check both, along with the order’s review history, before retrying or investigating an uncertain payment.</HelpTip></div>
      {orders.length === 0 ? <p className="hint mt-2">No orders recorded.</p> : <table className="mt-3 w-full min-w-[900px] text-left text-sm">
        <thead><tr className="border-b text-xs text-slate-500"><th className="py-2 pr-3">Organisation</th><th className="py-2 pr-3">Amount</th><th className="py-2 pr-3">Method / provider</th><th className="py-2 pr-3">Order</th><th className="py-2 pr-3">Payment</th><th className="py-2 pr-3">Reference</th><th className="py-2">Created</th></tr></thead>
        <tbody>{orders.map((order) => <tr key={order.id} className="border-b border-slate-100"><td className="py-2 pr-3">{order.organisationName}</td><td className="py-2 pr-3">{formatMoney(order.amountMinor, order.currency)}</td><td className="py-2 pr-3">{order.paymentMethod}{order.provider ? ` / ${order.provider}` : ''}</td><td className="py-2 pr-3">{order.orderStatus}</td><td className="py-2 pr-3">{order.paymentStatus ?? 'not started'}{order.verifiedAt ? ` · verified ${order.verifiedAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}` : ''}</td><td className="py-2 pr-3"><code>{order.reference ?? '—'}</code>{order.receiptId && <a className="ml-2 text-blue-700 underline" href={`/api/billing/receipts/${order.receiptId}`}>Receipt</a>}</td><td className="py-2">{order.createdAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}</td></tr>)}</tbody>
      </table>}
    </section>}

    {isAdministrator && <section className="card overflow-x-auto">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold text-slate-900">Entitlement history</h2><HelpTip label="Entitlement history">This is the audit trail of entitlement creation, reservation, consumption, release and adjustments. Use it to reconcile an order before issuing a manual grant or changing an entitlement.</HelpTip></div>
      {credits.length === 0 ? <p className="hint mt-2">No entitlements recorded.</p> : <table className="mt-3 w-full min-w-[640px] text-left text-sm">
        <thead><tr className="border-b text-xs text-slate-500"><th className="py-2 pr-3">Organisation</th><th className="py-2 pr-3">Source</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Order ID</th><th className="py-2">Issued</th></tr></thead>
        <tbody>{credits.map((credit) => <tr key={credit.id} className="border-b border-slate-100"><td className="py-2 pr-3">{credit.organisationName}</td><td className="py-2 pr-3">{credit.source}</td><td className="py-2 pr-3">{credit.status}</td><td className="py-2 pr-3"><code>{credit.orderId ?? '—'}</code></td><td className="py-2">{credit.issuedAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}</td></tr>)}</tbody>
      </table>}

    </section>}

    <PlatformBillingControls settings={settings} organisations={orgs} orders={orders} refunds={refunds} plans={plans} isAdministrator={isAdministrator} canFinanceReview={canFinanceReview} canFinalDecision={canFinalDecision} />

    {isAdministrator && <section className="card">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold text-slate-900">Recent billing audit history</h2><HelpTip label="Billing audit history">Records important billing actions, including who performed them and the target order or entitlement. Use the order-specific review history for the full payment decision sequence.</HelpTip></div>
      {audit.length === 0 ? <p className="hint mt-2">No billing audit events recorded.</p> : <ul className="mt-3 divide-y divide-slate-100">{audit.map((event, index) => <li key={`${event.action}-${event.targetId}-${index}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span><strong>{event.action}</strong> · {event.actor} · Organisation {event.organisationId ?? '—'} · Target {event.targetId ?? '—'}</span><time>{event.createdAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}</time></li>)}</ul>}
    </section>}
  </div>;
}
