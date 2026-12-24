import { ActionForm } from '@/components/ActionForm';
import { submitManualPayment } from '@/lib/actions/billing-operations';

export function ManualBillingForm({ organisationId, bank, cash }: { organisationId: string; bank: string | null; cash: string | null }) {
  if (!bank && !cash) return null;
  return <details className="mt-4 rounded-lg border border-slate-200 p-3">
    <summary className="cursor-pointer text-sm font-semibold">Submit a bank transfer or cash payment</summary>
    <div className="mt-3 space-y-2 text-sm text-slate-600">
      {bank && <p><strong>Bank transfer</strong> · {bank}</p>}
      {cash && <p><strong>Cash</strong> · {cash}</p>}
    </div>
    <ActionForm action={submitManualPayment} className="mt-3 space-y-2" submitLabel="Submit for review">
      <input type="hidden" name="organisationId" value={organisationId} />
      <label className="label">Payment method<select className="input" name="method">{bank && <option value="bank_transfer">Bank transfer</option>}{cash && <option value="cash">Cash</option>}</select></label>
      <label className="label">Transfer reference or cash receipt number<input className="input" name="reference" required minLength={4} maxLength={100} /></label>
    </ActionForm>
  </details>;
}
