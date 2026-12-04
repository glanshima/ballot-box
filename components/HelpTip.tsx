'use client';

import { useEffect, useId, useRef, useState } from 'react';

/** Click/tap help that remains in normal flow so it never covers the control it explains. */
export function HelpTip({ label, children }: { label: string; children: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="inline-flex min-w-0 max-w-full flex-col items-start align-middle">
      <button
        ref={triggerRef}
        type="button"
        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-full border border-indigo-300 bg-white px-2 text-xs font-bold text-indigo-800 hover:bg-indigo-50 focus-visible:outline-indigo-700"
        aria-label={`Help: ${label}`}
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={open ? id : undefined}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
      >
        <span aria-hidden="true">(i)</span>
      </button>
      <div
        id={id}
        role="tooltip"
        hidden={!open}
        className="mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-control border border-slate-300 bg-white p-3 text-left text-sm font-normal leading-relaxed text-slate-700 shadow-card"
      >
        {children}
      </div>
    </div>
  );
}
