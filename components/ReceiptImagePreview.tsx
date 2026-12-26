'use client';

import { useEffect, useState } from 'react';

export function ReceiptImagePreview({ receiptUrl }: { receiptUrl: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-2 text-left focus:outline-none focus:ring-2 focus:ring-blue-600"
        aria-label="Enlarge payment receipt"
      >
        <img
          src={receiptUrl}
          alt="Uploaded payment receipt"
          className="mx-auto max-h-[520px] w-full cursor-zoom-in object-contain"
          loading="lazy"
        />
        <span className="mt-2 block text-center text-xs font-medium text-blue-700">Click to enlarge receipt</span>
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Payment receipt preview"
          onClick={() => setOpen(false)}
        >
          <div className="relative flex max-h-full max-w-5xl flex-col items-center" onClick={event => event.stopPropagation()}>
            <div className="mb-2 flex w-full justify-end gap-3">
              <a
                href={`${receiptUrl}?download=1`}
                className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-900"
              >
                Download original
              </a>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-900"
                aria-label="Close receipt preview"
                autoFocus
              >
                Close
              </button>
            </div>
            <img
              src={receiptUrl}
              alt="Full payment receipt"
              className="max-h-[85vh] max-w-full rounded-lg bg-white object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
}
