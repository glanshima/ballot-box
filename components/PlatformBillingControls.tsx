import { ActionForm } from '@/components/ActionForm';
import { HelpTip } from '@/components/HelpTip';
import { ReceiptImagePreview } from '@/components/ReceiptImagePreview';
import { PaymentRequestDetails } from '@/components/PaymentRequestDetails';
import { PaymentRequestFilterList } from '@/components/PaymentRequestFilterList';
import { formatMoney } from '@/lib/payments/pricing';
import { OrderIdDisplay } from '@/components/OrderIdDisplay';
import { saveBillingSettings, grantBillingEntitlement, recommendManualPayment, decideManualPayment, requestBillingRefund, updateBillingRefund, saveBillingPlan } from '@/lib/actions/billing-operations';

type Settings = { amountMinor: number; currency: string; bankInstructions: string | null; cashInstructions: string | null };
type Order = {
  id: string; organisationName: string; orderStatus: string; provider: string | null;
  paymentStatus: string | null; entitlementStatus: string | null; amountMinor: number;
  paymentAmountMinor: number | null; currency: string; reference: string | null; receiptId: string | null;
  extractedReference: string | null; extractedAmount: string | null; extractedAmountLabel: string | null;
  extractedAmountRaw: string | null; extractedAmountEvidence: string | null; extractionStatus: string | null;
  referenceSource: string | null; amountSource: string | null; submittedByName: string | null;
  submittedByEmail: string | null; receiptUploadedAt: Date | null; submittedAt: Date | null; receiptOcrText: string | null; reviewerNames: string[]; approvalCount: number;
  isNewForAdmin: boolean;
  firstViewedAt: Date | null;
  reviewHistory: { actor: string; eventType: string; verifiedAmountMinor: number | null; note: string; createdAt: string }[];
  financeRecommendation: string | null; financeNote: string | null; financeReviewer: string | null; financeReviewedAt: Date | null; financeReviewRound: number | null; financeEvidenceReceiptId: string | null; financeReviewHistory: { round: number; recommendation: string; reviewer: string; note: string; createdAt: string; evidenceReceiptId: string }[]; finalDecision: string | null;
};
type Refund = { orderId: string; reference: string; status: string; reason: string };
type Plan = { id: string; name: string; description: string | null; amountMinor: number; currency: string; status: string; sortOrder: number };

export function PlatformBillingControls({ settings, organisations, orders, refunds, plans, isAdministrator, canFinanceReview, canFinalDecision }: {
  settings: Settings | null; organisations: { id: string; name: string }[]; orders: Order[]; refunds: Refund[]; plans: Plan[];
  isAdministrator: boolean; canFinanceReview: boolean; canFinalDecision: boolean;
}) {
  return <>
    {isAdministrator && <>
    <section className="card space-y-3">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold">Billing plans</h2><HelpTip label="Billing plans">Each active plan is offered to organisations for purchase and grants one real-election entitlement after confirmed payment. Draft plans are not offered; archived plans remain for historical orders. Editing a plan affects new orders only.</HelpTip></div>
      <p className="hint">Each active plan grants one real-election entitlement. Changes affect new orders only.</p>
      {plans.map(plan => <details key={plan.id} className="rounded-lg border border-slate-200 p-3">
        <summary className="cursor-pointer text-sm font-semibold">{plan.name} · {formatMoney(plan.amountMinor, plan.currency)} · {plan.status}</summary>
        <ActionForm action={saveBillingPlan} className="mt-3 grid gap-3 sm:grid-cols-2" submitLabel="Save plan">
          <input type="hidden" name="planId" value={plan.id} />
          <label className="label">Name<input className="input" name="name" required minLength={2} maxLength={100} defaultValue={plan.name} /></label>
          <label className="label">Price in minor units<input className="input" name="amountMinor" type="number" min="1" max="2147483647" required defaultValue={plan.amountMinor} /></label>
          <label className="label">Currency<input className="input" name="currency" maxLength={3} required defaultValue={plan.currency} /></label>
          <label className="label">Display order<input className="input" name="sortOrder" type="number" min="0" max="10000" defaultValue={plan.sortOrder} /></label>
          <label className="label sm:col-span-2">Description<textarea className="input" name="description" maxLength={500} defaultValue={plan.description ?? ''} /></label>
          <label className="label">Status<select className="input" name="status" defaultValue={plan.status}><option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option></select></label>
        </ActionForm>
      </details>)}
      <ActionForm action={saveBillingPlan} className="grid gap-3 rounded-lg border border-dashed border-slate-300 p-3 sm:grid-cols-2" submitLabel="Create plan">
        <label className="label">Name<input className="input" name="name" required minLength={2} maxLength={100} /></label>
        <label className="label">Price in minor units<input className="input" name="amountMinor" type="number" min="1" max="2147483647" required /></label>
        <label className="label">Currency<input className="input" name="currency" maxLength={3} required defaultValue="NGN" /></label>
        <label className="label">Display order<input className="input" name="sortOrder" type="number" min="0" max="10000" defaultValue="0" /></label>
        <label className="label sm:col-span-2">Description<textarea className="input" name="description" maxLength={500} /></label>
        <label className="label">Status<select className="input" name="status" defaultValue="draft"><option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option></select></label>
      </ActionForm>
    </section>
    <section className="card space-y-3">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold">Platform billing settings</h2><HelpTip label="Platform billing settings">These settings control the default price and payment instructions shown to organisations. Existing orders keep the price and currency recorded when they were created.</HelpTip></div>
      <p className="hint">Price changes apply to new orders. Leave payment instructions blank to hide that manual method.</p>
      <ActionForm action={saveBillingSettings} className="space-y-3" submitLabel="Save billing settings">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="label">Price in minor units<input className="input" name="amountMinor" type="number" min="1" max="2147483647" required defaultValue={settings?.amountMinor} /></label>
          <label className="label">Currency<input className="input" name="currency" required maxLength={3} defaultValue={settings?.currency ?? 'NGN'} /></label>
        </div>
        <label className="label">Bank transfer instructions<textarea className="input" name="bankInstructions" maxLength={1000} defaultValue={settings?.bankInstructions ?? ''} /></label>
        <label className="label">Cash payment instructions<textarea className="input" name="cashInstructions" maxLength={1000} defaultValue={settings?.cashInstructions ?? ''} /></label>
      </ActionForm>
    </section>
    <section className="card space-y-3">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold">Grant an entitlement</h2><HelpTip label="Manual entitlement grants">Use only for an authorised exception or promotion. This action grants one real-election entitlement without recording a customer payment. Enter a clear reason because the grant is audited.</HelpTip></div>
      <ActionForm action={grantBillingEntitlement} className="space-y-3" submitLabel="Grant one entitlement" confirm="Grant one election entitlement to this organisation?">
        <label className="label">Organisation<select className="input" name="organisationId" required>{organisations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label>
        <label className="label">Grant type<select className="input" name="source"><option value="manual_grant">Manual grant</option><option value="promotion">Promotion</option></select></label>
        <label className="label">Reason<input className="input" name="reason" required minLength={5} maxLength={500} /></label>
      </ActionForm>
    </section>
    </>}
    <section className="card space-y-3">
      <div className="flex items-center gap-2"><h2 className="text-lg font-bold">{canFinanceReview && !isAdministrator ? 'Finance payment review' : 'Payment review and refunds'}</h2><HelpTip label="Payment review responsibilities">{canFinanceReview && !isAdministrator ? 'Finance checks the receipt, reference and amount, then records a recommendation. Finance cannot make the final decision or issue an entitlement.' : 'The Administrator reviews Finance recommendations and makes the final decision. Only final approval confirms payment and issues the entitlement. Check the audit history before acting again.'}</HelpTip></div>
      <p className="hint">{canFinanceReview && !isAdministrator ? 'Review payment evidence and record a recommendation. The payment remains Awaiting Verification until the Administrator makes the final decision.' : 'Review Finance recommendations and make the final payment decision. Only final Administrator approval verifies the payment and issues the entitlement.'}</p>
      {(() => {
        const visibleOrders = orders.filter(o => o.paymentStatus === 'awaiting_verification' || o.paymentStatus === 'rejected' || o.orderStatus === 'paid');
        const counts = {
          all: visibleOrders.length,
          new: visibleOrders.filter(o => o.paymentStatus === 'awaiting_verification' && o.isNewForAdmin).length,
          pending: visibleOrders.filter(o => o.paymentStatus === 'awaiting_verification' && !o.isNewForAdmin).length,
          approved: visibleOrders.filter(o => o.orderStatus === 'paid').length,
          rejected: visibleOrders.filter(o => o.paymentStatus === 'rejected' || o.orderStatus === 'failed').length,
        };
        return <PaymentRequestFilterList counts={counts}>
          {visibleOrders.map(o => {
        const refund = refunds.find(r => r.orderId === o.id && r.status !== 'failed');
        const isIncoming = o.paymentStatus === 'awaiting_verification';
        const isNew = isIncoming && o.isNewForAdmin;
        const statusLabel = isIncoming ? (isNew ? 'NEW' : 'PENDING') : o.orderStatus === 'paid' ? 'APPROVED' : 'REJECTED';
        const statusKey = isIncoming ? (isNew ? 'new' : 'pending') : o.orderStatus === 'paid' ? 'approved' : 'rejected';
        return <div key={o.id} data-payment-status={statusKey}>
          <PaymentRequestDetails orderId={o.id} isNew={isNew}>
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-sm font-semibold">
            <span className="inline-flex flex-wrap items-center gap-1.5">{o.organisationName} · <OrderIdDisplay value={o.id} /></span>
            <span className={isNew ? 'rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800' : 'rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700'}>{statusLabel}</span>
          </summary>
          {o.paymentStatus === 'awaiting_verification' ? <>
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <p><strong>Order price:</strong> {formatMoney(o.amountMinor, o.currency)}</p>
              <p><strong>Submitted amount:</strong> {o.paymentAmountMinor == null ? 'Not recorded' : formatMoney(o.paymentAmountMinor, o.currency)}</p>
              <p><strong>Submitted by:</strong> {o.submittedByName ?? 'Unknown'}{o.submittedByEmail ? ` · ${o.submittedByEmail}` : ''}</p>
              <p><strong>Receipt uploaded:</strong> {o.receiptUploadedAt ? o.receiptUploadedAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' }) : 'Not recorded'}</p>
              <p><strong>Payment submitted:</strong> {o.submittedAt ? o.submittedAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' }) : 'Not recorded'}</p>
              {o.firstViewedAt && <p><strong>First viewed by you:</strong> {o.firstViewedAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}</p>}
              <p><strong>Reference:</strong> <code>{o.reference ?? '—'}</code> ({o.referenceSource ?? 'user-confirmed'})</p>
              <p><strong>OCR reference:</strong> <code>{o.extractedReference ?? 'Not extracted'}</code></p>
              <p><strong>OCR amount:</strong> {o.extractedAmount ? `${o.currency} ${o.extractedAmount}` : 'Not extracted'}{o.extractedAmountLabel ? ` · label: ${o.extractedAmountLabel}` : ''}</p>
              <p><strong>Amount source:</strong> {o.amountSource ?? 'Not recorded'} · extraction: {o.extractionStatus ?? 'unknown'}</p>
              <p><strong>Legacy approvals:</strong> {o.approvalCount} {o.approvalCount === 1 ? 'record' : 'records'}{o.reviewerNames.length ? ` · ${o.reviewerNames.join(', ')}` : ''} <HelpTip label="Legacy approval records">These are records from the earlier approval workflow. They are shown for audit context only and are not a substitute for the current Finance recommendation and Administrator final decision.</HelpTip></p>
              {o.financeRecommendation && <p><strong>Latest Finance review{ o.financeReviewRound ? ` · round ${o.financeReviewRound}` : ''}:</strong> {o.financeRecommendation.replaceAll('_', ' ')}{o.financeReviewer ? ` · ${o.financeReviewer}` : ''}{o.financeReviewedAt ? ` · ${o.financeReviewedAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}` : ''}</p>}
              {o.financeNote && <p className="sm:col-span-2"><strong>Finance note:</strong> {o.financeNote}</p>}

            </div>
            {o.extractedAmountEvidence && <p className="mt-2 rounded bg-slate-50 p-2 text-xs text-slate-700"><strong>OCR evidence:</strong> {o.extractedAmountEvidence}</p>}
            {o.receiptOcrText && <details className="mt-2 rounded border border-slate-200 p-2"><summary className="cursor-pointer text-xs font-semibold inline-flex items-center gap-1">View full OCR text returned by Google Vision <HelpTip label="Receipt OCR text">This is the text detected by automated receipt reading. OCR can misread digits or labels; always compare the extracted reference and amount with the original receipt. The OCR text is supporting evidence, not proof that funds were received.</HelpTip></summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-700">{o.receiptOcrText.slice(0, 12000)}</pre></details>}

            {o.receiptId && <div className="mt-3 space-y-2">
              <ReceiptImagePreview receiptUrl={`/api/billing/receipts/${o.receiptId}`} />
              <a className="text-blue-700 underline" href={`/api/billing/receipts/${o.receiptId}?download=1`} target="_blank" rel="noreferrer">Download original receipt</a>
            </div>}
            {canFinanceReview && !isAdministrator && (!o.financeRecommendation || (o.financeRecommendation === 'more_information' && o.receiptId && o.financeEvidenceReceiptId !== o.receiptId)) && <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(['verified','rejected','more_information'] as const).map(recommendation =>
                <ActionForm key={recommendation} action={recommendManualPayment} className="space-y-2" submitLabel={recommendation === 'verified' ? 'Recommend verification' : recommendation === 'rejected' ? 'Recommend rejection' : 'Request more information'} confirm="Record this Finance recommendation?">
                  <input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="recommendation" value={recommendation} />
                  {recommendation === 'verified' && <label className="label"><span className="inline-flex items-center gap-1">Finance-verified amount ({o.currency}, major units)<HelpTip label="Finance-verified amount">Enter the amount independently confirmed from the receiving account or cash record, not simply the amount typed by the organisation. It must exactly match the order price.</HelpTip></span><input className="input" name="verifiedAmount" type="text" inputMode="decimal" required placeholder="e.g. 20,000.00" /></label>}
                  <label className="label"><span className="inline-flex items-center gap-1">{recommendation === 'more_information' ? 'What must the organisation provide?' : 'Finance review note'}<HelpTip label="Finance review note">Record concise, factual findings. If requesting more information, specify exactly which document or detail is missing. The note becomes part of the permanent payment audit history.</HelpTip></span><input className="input" name="reason" required minLength={5} maxLength={500} /></label>
                </ActionForm>)}
            </div>}
            {canFinalDecision && (o.financeRecommendation === 'verified' || o.financeRecommendation === 'rejected') && <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {o.financeRecommendation === 'verified' ? <ActionForm action={decideManualPayment} className="space-y-2" submitLabel="Verify payment and issue entitlement" confirm="This is the final Administrator approval. Confirm the amount and receipt of funds?">
                <input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="decision" value="approve" />
                <label className="label"><span className="inline-flex items-center gap-1">Administrator-verified amount ({o.currency}, major units)<HelpTip label="Administrator final amount">Independently confirm the funds and enter the exact amount received. This is the final approval step and issues the entitlement; do not repeat it if the order already shows a final decision.</HelpTip></span><input className="input" name="verifiedAmount" type="text" inputMode="decimal" required placeholder="e.g. 20,000.00" /></label>
                <label className="label"><span className="inline-flex items-center gap-1">Final decision note <HelpTip label="Administrator decision note">Explain the reason for the final decision and confirm the evidence considered. This note is retained in the audit history.</HelpTip></span><input className="input" name="reason" required minLength={5} maxLength={500} /></label>
              </ActionForm> : <p className="hint">Finance recommends rejection. Review the evidence and record the Administrator’s final rejection.</p>}
              <ActionForm action={decideManualPayment} className="space-y-2" submitLabel="Record final rejection" confirm="Record the Administrator&apos;s final rejection?">
                <input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="decision" value="reject" />
                <label className="label"><span className="inline-flex items-center gap-1">Final rejection reason <HelpTip label="Final rejection reason">State the specific reason for rejecting the payment. This is the Administrator’s final decision and is retained in the audit history.</HelpTip></span><input className="input" name="reason" required minLength={5} maxLength={500} /></label>
              </ActionForm>
            </div>}
            {!isAdministrator && !canFinanceReview && <p className="hint mt-3">You have read-only billing access. You cannot review or decide this payment.</p>}
            {canFinanceReview && !isAdministrator && (o.financeRecommendation === 'verified' || o.financeRecommendation === 'rejected') && <p className="hint mt-3">Finance review recorded. Awaiting the Administrator&apos;s final decision.</p>}

          </> : isAdministrator && refund ?
            <ActionForm action={updateBillingRefund} className="mt-3 space-y-2" submitLabel={o.provider === 'paystack' ? 'Refresh refund status' : 'Record refund completion'} confirm={o.provider === 'paystack' ? undefined : 'Have the funds been returned to the customer?'}>
              <input type="hidden" name="orderId" value={o.id} /><p className="text-sm">Refund {refund.status} · {refund.reference} <HelpTip label="Refund status">For Paystack refunds, refresh status to reconcile with the provider. For bank transfer or cash refunds, record completion only after confirming that funds were actually returned. Do not request a second refund while one is pending.</HelpTip></p>
              {o.provider !== 'paystack' && <label className="label"><span className="inline-flex items-center gap-1">External refund receipt <HelpTip label="External refund receipt">Enter the bank or payment receipt reference proving that the refund was sent. Do not mark the refund complete without independent evidence.</HelpTip></span><input className="input" name="receipt" required minLength={5} maxLength={100} /></label>}
            </ActionForm> :
            isAdministrator && o.entitlementStatus !== 'available' ? <p className="hint mt-3">Refund unavailable while the entitlement is reserved or consumed.</p> :
            isAdministrator ? <ActionForm action={requestBillingRefund} className="mt-3 space-y-2" submitLabel="Request full refund" confirm="Request a full refund for this unused entitlement?">
              <input type="hidden" name="orderId" value={o.id} />
              <label className="label"><span className="inline-flex items-center gap-1">Refund reason <HelpTip label="Refund reason">Explain why the unused entitlement is being refunded. Refunds are full refunds and cannot be requested while the entitlement is reserved or consumed.</HelpTip></span><input className="input" name="reason" required minLength={5} maxLength={500} /></label>
            </ActionForm> : null}
          {(o.submittedAt || o.financeReviewHistory.length > 0 || o.reviewHistory.length > 0 || o.finalDecision) && <section className="mt-3 space-y-2 rounded-lg border border-slate-200 p-3 text-xs">
            <strong>Payment review audit history</strong><HelpTip label="Payment audit history">This is the chronological record of submission, Finance recommendations, evidence versions and the Administrator’s final decision. Legacy approval entries are historical records and do not automatically satisfy the current review workflow. Check the latest final decision before taking action.</HelpTip>
            {(o.submittedAt || o.submittedByName || o.submittedByEmail) && <p><strong>Submitted by:</strong> {o.submittedByName ?? 'Unknown'}{o.submittedByEmail ? ` · ${o.submittedByEmail}` : ''}{o.submittedAt ? ` · ${o.submittedAt.toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}` : ''}</p>}
            {o.financeReviewHistory.length > 0 && <div><strong>Finance recommendations</strong><ol className="mt-1 space-y-1">{o.financeReviewHistory.map((review) => <li key={review.round} className="rounded bg-slate-50 p-2">Round {review.round} · {review.recommendation.replaceAll('_', ' ')} · {review.reviewer} · {new Date(review.createdAt).toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}<p>{review.note}</p><a className="mt-1 inline-block text-blue-700 underline" href={`/api/billing/receipts/${review.evidenceReceiptId}`} target="_blank" rel="noreferrer">Open evidence for round {review.round}</a></li>)}</ol></div>}
            {o.finalDecision && <p><strong>Administrator final decision:</strong> {o.finalDecision === 'verified' ? 'Verified' : 'Rejected'}</p>}
            {o.reviewHistory.length > 0 && <div><strong>Decision and evidence events</strong><ul className="mt-1 space-y-1">{o.reviewHistory.map((event, index) => <li key={index} className="rounded bg-slate-50 p-2"><strong>{event.eventType === 'approval_recorded' ? (o.finalDecision ? 'Administrator final approval' : 'Historical approval event') : event.eventType === 'rejected' ? (o.finalDecision ? 'Administrator final rejection' : 'Historical rejection event') : event.eventType.replaceAll('_', ' ')}</strong> · {event.actor} · {new Date(event.createdAt).toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}{event.verifiedAmountMinor != null && <> · verified {formatMoney(event.verifiedAmountMinor, o.currency)}</>}<p>{event.note}</p></li>)}</ul></div>}
            {o.finalDecision && <p><strong>Entitlement:</strong> {o.entitlementStatus ?? 'No entitlement issued'}</p>}
          </section>}
          </PaymentRequestDetails>
        </div>;
          })}
        </PaymentRequestFilterList>;
      })()}
    </section>
  </>;
}
