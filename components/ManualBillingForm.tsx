'use client';

import { startTransition, useActionState, useEffect, useRef, useState, type DragEvent } from 'react';
import { submitManualPayment } from '@/lib/actions/billing-operations';
import { formatMoney } from '@/lib/payments/pricing';
import { scanBillingReceipt } from '@/lib/actions/billing-receipts';
import { HelpTip } from '@/components/HelpTip';

type UploadedReceipt = {
  receiptId: string;
  reference: string;
  amount: string;
  name: string;
  previewUrl: string;
  scanMessage?: string;
  amountLabel?: string | null;
};

export function ManualBillingForm({ organisationId, bank, cash, plans }: { organisationId: string; bank: string | null; cash: string | null; plans: { id: string; name: string; amountMinor: number; currency: string }[] }) {
  const [state, submit, submitting] = useActionState(submitManualPayment, null);
  const [receipt, setReceipt] = useState<UploadedReceipt | null>(null);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const attempt = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const url = receipt?.previewUrl;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [receipt?.previewUrl]);

  useEffect(() => {
    if (state?.ok) {
      setReceipt(null);
      setPreviewOpen(false);
      if (input.current) input.current.value = '';
    }
  }, [state]);

  async function scan(file?: File) {
    if (!file) return;
    const current = ++attempt.current;
    setReceipt(null);
    setPreviewOpen(false);
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024 || !file.size) {
      setScanning(false);
      setError('Choose a JPEG, PNG or WebP image up to 2 MB.');
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    setScanning(true);
    const form = new FormData();
    form.set('receipt', file);
    try {
      const result = await scanBillingReceipt(organisationId, form);
      if (current !== attempt.current) {
        URL.revokeObjectURL(previewUrl);
        return;
      }
      if (result.ok) {
        setReceipt({
          receiptId: result.receiptId,
          reference: result.reference ?? '',
          amount: result.amount ?? '',
          name: file.name,
          previewUrl,
          scanMessage: result.scanMessage,
          amountLabel: result.amountLabel,
        });
      } else {
        URL.revokeObjectURL(previewUrl);
        setError(result.error);
      }
    } catch {
      URL.revokeObjectURL(previewUrl);
      if (current === attempt.current) setError('Receipt upload failed. Please try again.');
    } finally {
      if (current === attempt.current) setScanning(false);
    }
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (!submitting) void scan(event.dataTransfer.files[0]);
  }

  if ((!bank && !cash) || plans.length === 0) return null;
  return <details className="mt-4 rounded-lg border border-slate-200 p-3">
    <summary className="cursor-pointer text-sm font-semibold">Submit a bank transfer or cash payment</summary>
    <div className="mt-2 flex items-center gap-1 text-xs text-slate-600">Payment submission guidance <HelpTip label="Manual payment submission">Choose the plan and payment method, upload the original receipt, and confirm the extracted reference and amount. Submission places the order in Awaiting Verification; it does not activate an entitlement. Keep the original receipt until the review is complete.</HelpTip></div>
    <div className="mt-3 space-y-2 text-sm text-slate-600">
      {bank && <p><strong>Bank transfer</strong> · {bank}</p>}
      {cash && <p><strong>Cash</strong> · {cash}</p>}
    </div>
    <form className="mt-3 space-y-3" onSubmit={event => {
      event.preventDefault();
      if (!receipt || !receipt.reference.trim() || !receipt.amount.trim() || scanning || submitting) return;
      const fd = new FormData(event.currentTarget);
      fd.set('organisationId', organisationId);
      fd.set('receiptId', receipt.receiptId);
      startTransition(() => submit(fd));
    }}>
      <label className="label"><span className="inline-flex items-center gap-1">Billing plan <HelpTip label="Billing plan selection">The selected plan determines the exact amount due and the entitlement associated with the order. Check the plan name and price before submitting.</HelpTip></span><select className="input" name="planId" required>{plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} — {formatMoney(plan.amountMinor, plan.currency)}</option>)}</select></label>
      <label className="label"><span className="inline-flex items-center gap-1">Payment method <HelpTip label="Payment method">Choose the method actually used. Only methods configured by BallotBox are available here.</HelpTip></span><select className="input" name="method">
        {bank && <option value="bank_transfer">Bank transfer</option>}{cash && <option value="cash">Cash</option>}
      </select></label>
      <div className={`rounded-lg border-2 border-dashed p-5 text-center ${dragging ? 'border-blue-600 bg-blue-50' : 'border-slate-300'}`}
        onDragOver={event => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)} onDrop={drop}>
        <p className="text-sm font-medium">Drag and drop a receipt image here</p>
        <p className="my-1 text-xs text-slate-500">JPEG, PNG or WebP, up to 2 MB</p>
        <label className="btn btn-secondary mt-2 cursor-pointer">
          Browse files
          <input ref={input} type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={submitting}
            onChange={event => { void scan(event.target.files?.[0]); event.target.value = ''; }} />
        </label>
      </div>
      <p className="hint">Receipt images are sent to Google Cloud Vision to read the payment reference and amount. The image remains available for your review.</p>
      {scanning && <p role="status" className="hint">Uploading receipt and reading reference and amount…</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {receipt && <>
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 p-2">
          <button type="button" onClick={() => setPreviewOpen(true)} className="shrink-0 rounded focus:outline-none focus:ring-2 focus:ring-blue-600" aria-label="Enlarge uploaded receipt preview">
            <img src={receipt.previewUrl} alt="Uploaded payment receipt preview" className="h-24 w-20 rounded object-cover" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{receipt.name}</p>
            <button type="button" onClick={() => setPreviewOpen(true)} className="text-xs font-medium text-blue-700 underline">View full receipt</button>
          </div>
        </div>
        {receipt.scanMessage
          ? <p className="text-sm text-amber-800" role="status">Some receipt details could not be identified automatically. Check the receipt preview and complete the fields below.</p>
          : <p className="text-sm text-emerald-800" role="status">Receipt details extracted. Please confirm both fields match the receipt.</p>}
        <label className="label"><span className="inline-flex items-center gap-1">Transfer reference or cash receipt number <HelpTip label="Payment reference">Check the bank transaction reference or cash receipt number against the uploaded image. Correct OCR mistakes manually; this reference is used by reviewers to trace the payment.</HelpTip></span>
          <input className="input" name="reference" value={receipt.reference} maxLength={128} autoComplete="off"
            onChange={event => setReceipt(current => current ? { ...current, reference: event.target.value } : current)}
            placeholder="Enter or confirm the reference printed on the receipt" />
        </label>
        {receipt.amountLabel && <p className="text-xs text-slate-600">Amount label read from receipt: <strong>{receipt.amountLabel}</strong></p>}
        <label className="label"><span className="inline-flex items-center gap-1">Amount paid ({'NGN or configured currency'}) <HelpTip label="Amount paid">Enter the amount shown as paid on the receipt. The reviewer independently verifies it, and the amount must exactly match the selected plan price.</HelpTip></span>
          <input className="input" name="amount" type="text" inputMode="decimal" value={receipt.amount} maxLength={24} autoComplete="off"
            onChange={event => setReceipt(current => current ? { ...current, amount: event.target.value } : current)}
            onBlur={() => setReceipt(current => {
              if (!current) return current;
              const value = current.amount.trim();
              const match = value.match(/^(₦|NGN|N)?\s*(\d[\d,]*)(?:\.(\d{0,2}))?\s*(NGN)?$/i);
              if (!match || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(match[2]!)) return current;
              const whole = match[2]!.replace(/,/g, '');
              const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
              const prefix = match[1] ? match[1] + ' ' : '';
              const suffix = match[4] ? ' NGN' : '';
              return { ...current, amount: prefix + grouped + '.' + (match[3] ?? '').padEnd(2, '0') + suffix };
            })}
            placeholder="Enter or confirm the amount paid, e.g. 25,000.00" />
        </label>
      </>}
      <button type="submit" className="btn btn-primary" disabled={!receipt || receipt.reference.trim().length < 3 || !receipt.amount.trim() || scanning || submitting}>
        {submitting ? 'Submitting…' : 'Submit for review'}
      </button>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-emerald-800">{state.message}</p>}
    </form>
    {previewOpen && receipt && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Full receipt preview" onClick={() => setPreviewOpen(false)}>
      <div className="relative max-h-full max-w-3xl" onClick={event => event.stopPropagation()}>
        <button type="button" onClick={() => setPreviewOpen(false)} className="absolute -right-2 -top-3 rounded-full bg-white px-3 py-1 text-sm font-semibold text-slate-900 shadow" aria-label="Close receipt preview">Close</button>
        <img src={receipt.previewUrl} alt="Full uploaded payment receipt" className="max-h-[85vh] max-w-full rounded-lg bg-white object-contain" />
      </div>
    </div>}
  </details>;
}
