'use client';

import { startTransition, useActionState, useEffect, useRef, useState, type DragEvent } from 'react';
import { submitManualPayment } from '@/lib/actions/billing-operations';
import { scanBillingReceipt } from '@/lib/actions/billing-receipts';

export function ManualBillingForm({ organisationId, bank, cash }: { organisationId: string; bank: string | null; cash: string | null }) {
  const [state, submit, submitting] = useActionState(submitManualPayment, null);
  const [receipt, setReceipt] = useState<{ receiptId: string; reference: string; name: string } | null>(null);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const attempt = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state?.ok) {
      setReceipt(null);
      if (input.current) input.current.value = '';
    }
  }, [state]);

  async function scan(file?: File) {
    if (!file) return;
    const current = ++attempt.current;
    setReceipt(null);
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024 || !file.size) {
      setScanning(false);
      setError('Choose a JPEG, PNG or WebP image up to 2 MB.');
      return;
    }
    setScanning(true);
    const form = new FormData();
    form.set('receipt', file);
    try {
      const result = await scanBillingReceipt(organisationId, form);
      if (current !== attempt.current) return;
      if (result.ok) setReceipt({ receiptId: result.receiptId, reference: result.reference, name: file.name });
      else setError(result.error);
    } catch {
      if (current === attempt.current) setError('Receipt scanning failed. Please try again.');
    } finally {
      if (current === attempt.current) setScanning(false);
    }
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (!submitting) void scan(event.dataTransfer.files[0]);
  }

  if (!bank && !cash) return null;
  return <details className="mt-4 rounded-lg border border-slate-200 p-3">
    <summary className="cursor-pointer text-sm font-semibold">Submit a bank transfer or cash payment</summary>
    <div className="mt-3 space-y-2 text-sm text-slate-600">
      {bank && <p><strong>Bank transfer</strong> · {bank}</p>}
      {cash && <p><strong>Cash</strong> · {cash}</p>}
    </div>
    <form className="mt-3 space-y-3" onSubmit={event => {
      event.preventDefault();
      if (!receipt || scanning || submitting) return;
      const fd = new FormData(event.currentTarget);
      fd.set('organisationId', organisationId);
      fd.set('receiptId', receipt.receiptId);
      startTransition(() => submit(fd));
    }}>
      <label className="label">Payment method<select className="input" name="method">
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
      <p className="hint">Receipt images are sent to Google Cloud Vision to read the reference.</p>
      {scanning && <p role="status" className="hint">Reading receipt…</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {receipt && <p className="hint" role="status">Uploaded {receipt.name}</p>}
      <label className="label">Transfer reference or cash receipt number
        <input className="input" value={receipt?.reference ?? ''} readOnly placeholder="Extracted from receipt" />
      </label>
      <button type="submit" className="btn btn-primary" disabled={!receipt || scanning || submitting}>
        {submitting ? 'Submitting…' : 'Submit for review'}
      </button>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-emerald-800">{state.message}</p>}
    </form>
  </details>;
}
