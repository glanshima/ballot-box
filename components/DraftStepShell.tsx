'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { DraftStepNumber, DraftStepSummary } from '@/lib/election-setup';

export function DraftStepShell({
  base,
  step,
  steps,
  prevLabel,
  nextLabel,
  children,
}: {
  base: string;
  step: DraftStepNumber;
  steps: DraftStepSummary[];
  prevLabel?: string;
  nextLabel?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const [dirty, setDirty] = useState(false);
  const dirtyFormsRef = useRef(new Set<HTMLFormElement>());
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const stayBtnRef = useRef<HTMLButtonElement>(null);
  const dialogId = useId();

  useEffect(() => {
    dirtyFormsRef.current.clear();
    setDirty(false);
    setPendingHref(null);
  }, [step]);

  useEffect(() => {
    const onSaved = (event: Event) => {
      const form = (event as CustomEvent<{ form?: HTMLFormElement | null }>).detail?.form;
      if (form) dirtyFormsRef.current.delete(form);
      else dirtyFormsRef.current.clear();
      setDirty(dirtyFormsRef.current.size > 0);
    };
    window.addEventListener('ballotbox:form-saved', onSaved);
    return () => window.removeEventListener('ballotbox:form-saved', onSaved);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const onLinkClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest<HTMLAnchorElement>('a[href]');
      if (!link || link.target || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.href === window.location.href) return;
      event.preventDefault();
      setPendingHref(url.pathname + url.search + url.hash);
    };
    document.addEventListener('click', onLinkClick, true);
    return () => document.removeEventListener('click', onLinkClick, true);
  }, [dirty]);

  useEffect(() => {
    if (!pendingHref) return;
    stayBtnRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPendingHref(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingHref]);

  function markDirty(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return;
    const form = target.closest('form');
    if (!form) return;
    if (form?.dataset.dirtyIgnore === 'true') return;
    if (form?.method?.toLowerCase() === 'get') return;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
      dirtyFormsRef.current.add(form);
      setDirty(true);
    }
  }

  function navigateTo(href: string) {
    if (dirty) {
      setPendingHref(href);
      return;
    }
    router.push(href);
  }

  const prevHref = step > 1 ? `${base}?step=${step - 1}` : null;
  const nextHref = step < 5 ? `${base}?step=${step + 1}` : null;

  return (
    <div
      ref={containerRef}
      onInput={(e) => markDirty(e.target)}
      onChange={(e) => markDirty(e.target)}
      className="space-y-6"
    >
      <nav aria-label="Election setup steps" className="rounded-surface border border-slate-200 bg-white p-2 sm:p-3">
        <ol className="grid grid-cols-2 gap-2 lg:grid-cols-5">
          {steps.map((item) => {
            const active = item.step === step;
            const complete = item.status === 'complete';
            const tooltipId = `draft-step-tip-${item.step}`;
            return (
              <li key={item.step} className={item.step === 5 ? 'col-span-2 lg:col-span-1' : ''}>
                <Link
                  href={`${base}?step=${item.step}`}
                  aria-current={active ? 'step' : undefined}
                  aria-describedby={tooltipId}
                  className={`group relative flex min-w-0 items-center gap-2 rounded-control border px-2.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 ${
                    active
                      ? 'border-indigo-600 bg-indigo-50'
                      : 'border-transparent bg-transparent hover:bg-slate-50'
                  }`}
                >
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    active
                      ? 'bg-indigo-700 text-white'
                      : complete
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-600'
                  }`} aria-hidden="true">
                    {complete ? '✓' : item.step}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-slate-900">{item.label}</span>
                    <span className={`block truncate text-[11px] ${complete ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {item.statusCopy}
                    </span>
                  </span>
                  <span
                    id={tooltipId}
                    role="tooltip"
                    className="pointer-events-none absolute left-0 top-full z-30 mt-2 hidden w-64 rounded-control border border-slate-200 bg-slate-900 px-3 py-2 text-xs font-normal leading-relaxed text-white shadow-lg md:group-hover:block md:group-focus-within:block"
                  >
                    {item.tooltip}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>

      {dirty && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950"
        >
          <span>You have unsaved changes on this step. Use the section&apos;s Save button before continuing.</span>
        </div>
      )}

      {children}

      <nav
        aria-label="Step navigation"
        className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          {prevHref ? (
            <button
              type="button"
              onClick={() => navigateTo(prevHref)}
              className="btn btn-secondary w-full sm:w-auto"
            >
              ← {prevLabel ?? `Back to Step ${step - 1}`}
            </button>
          ) : (
            <Link href="/admin" className="btn btn-secondary w-full sm:w-auto">
              ← All elections
            </Link>
          )}
        </div>
        <div>
          {nextHref && (
            <button
              type="button"
              onClick={() => navigateTo(nextHref)}
              className="btn btn-primary w-full sm:w-auto"
            >
              {nextLabel ?? `Continue to Step ${step + 1}`} →
            </button>
          )}
        </div>
      </nav>

      {pendingHref && (
        <div
          className="motion-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby={dialogId}
          onClick={() => setPendingHref(null)}
        >
          <div
            className="motion-modal-panel w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id={dialogId} className="text-lg font-bold text-slate-900">
              Unsaved changes
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              You edited a form on this step without saving. If you leave now, those edits will not be saved.
            </p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                ref={stayBtnRef}
                type="button"
                className="btn btn-primary"
                onClick={() => setPendingHref(null)}
              >
                Stay on this step
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const target = pendingHref;
                  setDirty(false);
                  dirtyFormsRef.current.clear();
                  setPendingHref(null);
                  router.push(target);
                }}
              >
                Discard &amp; continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
