import { ActionForm } from '@/components/ActionForm';
import { saveBillingSettings, grantBillingEntitlement, reviewManualPayment, requestBillingRefund, updateBillingRefund } from '@/lib/actions/billing-operations';

type Settings = { amountMinor: number; currency: string; bankInstructions: string | null; cashInstructions: string | null };
type Order = { id: string; organisationName: string; orderStatus: string; provider: string | null; paymentStatus: string | null; entitlementStatus: string | null };
type Refund = { orderId: string; reference: string; status: string; reason: string };

export function PlatformBillingControls({ settings, organisations, orders, refunds }: {
  settings: Settings | null; organisations: { id: string; name: string }[]; orders: Order[]; refunds: Refund[];
}) {
  return <>
    <section className="card space-y-3">
      <h2 className="text-lg font-bold">Platform billing settings</h2>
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
      <h2 className="text-lg font-bold">Grant an entitlement</h2>
      <ActionForm action={grantBillingEntitlement} className="space-y-3" submitLabel="Grant one entitlement" confirm="Grant one election entitlement to this organisation?">
        <label className="label">Organisation<select className="input" name="organisationId" required>{organisations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label>
        <label className="label">Grant type<select className="input" name="source"><option value="manual_grant">Manual grant</option><option value="promotion">Promotion</option></select></label>
        <label className="label">Reason<input className="input" name="reason" required minLength={5} maxLength={500} /></label>
      </ActionForm>
    </section>
    <section className="card space-y-3">
      <h2 className="text-lg font-bold">Payment review and refunds</h2>
      <p className="hint">Confirm manual payments only after checking receipt of funds. Full refunds are available for unused purchased entitlements.</p>
      {orders.filter(o => o.paymentStatus === 'awaiting_verification' || o.orderStatus === 'paid').map(o => {
        const refund = refunds.find(r => r.orderId === o.id && r.status !== 'failed');
        return <details key={o.id} className="rounded-lg border border-slate-200 p-3">
          <summary className="cursor-pointer text-sm font-semibold">{o.organisationName} · {o.id}</summary>
          {o.paymentStatus === 'awaiting_verification' ? <div className="mt-3 grid gap-3 sm:grid-cols-2">{(['approve','reject'] as const).map(decision =>
            <ActionForm key={decision} action={reviewManualPayment} className="space-y-2" submitLabel={decision === 'approve' ? 'Confirm payment' : 'Reject payment'} confirm={'Confirm this review decision?'}>
              <input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="decision" value={decision} />
              <label className="label">Review reason<input className="input" name="reason" required minLength={5} maxLength={500} /></label>
            </ActionForm>)}</div> : refund ?
            <ActionForm action={updateBillingRefund} className="mt-3 space-y-2" submitLabel={o.provider === 'paystack' ? 'Refresh refund status' : 'Record refund completion'} confirm={o.provider === 'paystack' ? undefined : 'Have the funds been returned to the customer?'}>
              <input type="hidden" name="orderId" value={o.id} /><p className="text-sm">Refund {refund.status} · {refund.reference}</p>
              {o.provider !== 'paystack' && <label className="label">External refund receipt<input className="input" name="receipt" required minLength={5} maxLength={100} /></label>}
            </ActionForm> :
            o.entitlementStatus !== 'available' ? <p className="hint mt-3">Refund unavailable while the entitlement is reserved or consumed.</p> :
            <ActionForm action={requestBillingRefund} className="mt-3 space-y-2" submitLabel="Request full refund" confirm="Request a full refund for this unused entitlement?">
              <input type="hidden" name="orderId" value={o.id} />
              <label className="label">Refund reason<input className="input" name="reason" required minLength={5} maxLength={500} /></label>
            </ActionForm>}
        </details>;
      })}
    </section>
  </>;
}
