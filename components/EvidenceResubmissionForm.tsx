'use client';

import { useEffect, useState, useActionState, startTransition } from 'react';
import { resubmitManualPaymentEvidence } from '@/lib/actions/billing-operations';
import { scanBillingReceipt } from '@/lib/actions/billing-receipts';

export function EvidenceResubmissionForm({ organisationId, orderId, method, amountMinor, currency }: {
  organisationId: string; orderId: string; method: string; amountMinor: number; currency: string;
}) {
  const [state, action, pending] = useActionState(resubmitManualPaymentEvidence, null);
  const [receiptId, setReceiptId] = useState('');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState((amountMinor / 100).toFixed(2));
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function upload(file?: File) {
    if (!file) return;
    setError('');
    setReceiptId('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 2 * 1024 * 1024) {
      setError('Choose a JPEG, PNG or WebP image up to 2 MB.');
      return;
    }
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(file));
    const data = new FormData();
    data.set('receipt', file);
    setScanning(true);
    try {
      const result = await scanBillingReceipt(organisationId, data);
      if (result.ok) {
        setReceiptId(result.receiptId);
        setReference(result.reference ?? '');
        if (result.amount) setAmount(result.amount);
      } else setError(result.error);
    } catch { setError('Receipt upload failed. Please try again.'); }
    finally { setScanning(false); }
  }

  return <details className="rounded-lg border border-amber-200 bg-amber-50 p-3">
    <summary className="cursor-pointer text-sm font-semibold text-amber-950">Additional evidence requested — submit updated receipt</summary>
    <p className="mt-2 text-xs text-slate-600">Upload the new receipt and confirm the reference and amount. The original receipt and all earlier Finance reviews are retained.</p>
    <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      data.set('organisationId', organisationId);
      data.set('orderId', orderId);
      data.set('receiptId', receiptId);
      startTransition(() => action(data));
    }}>
      <label className="label sm:col-span-2">Updated receipt image
        <input className="input" type="file" accept="image/jpeg,image/png,image/webp" disabled={pending || scanning} required onChange={event => { void upload(event.target.files?.[0]); }} />
      </label>
      {preview && <img src={preview} alt="Updated receipt preview" className="max-h-48 w-fit rounded border border-slate-200 object-contain sm:col-span-2" />}
      {scanning && <p role="status" className="hint sm:col-span-2">Uploading and reading receipt…</p>}
      {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p>}
      <label className="label">Updated transaction reference
        <input className="input" name="reference" value={reference} onChange={event => setReference(event.target.value)} minLength={3} maxLength={128} required />
      </label>
      <label className="label">Amount paid ({currency})
        <input className="input" name="amount" value={amount} onChange={event => setAmount(event.target.value)} maxLength={24} required />
      </label>
      <p className="hint sm:col-span-2">Original payment method: {method.replaceAll('_', ' ')}. Order price: {(amountMinor / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}.</p>
      <button className="btn btn-primary sm:col-span-2" type="submit" disabled={!receiptId || !reference.trim() || !amount.trim() || scanning || pending}>{pending ? 'Submitting…' : 'Submit updated evidence'}</button>
      {state?.error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-emerald-800 sm:col-span-2">{state.message}</p>}
    </form>
  </details>;
}
