'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  parseDraftStep,
  type DraftStepSummary,
  type ReadinessState,
  type WorkspaceTab,
} from '@/lib/election-setup';

const STATUS_STYLE: Record<ReadinessState, { pill: string; icon: string; label: string }> = {
  complete: { pill: 'bg-stamp-soft text-stamp-ink', icon: '✓', label: 'Complete' },
  attention: { pill: 'bg-amber-100 text-amber-950', icon: '!', label: 'Needs attention' },
  blocked: { pill: 'bg-red-100 text-red-900', icon: '!', label: 'Incomplete' },
};

export function ElectionWorkspaceNav({
  base,
  isDraft,
  draftSteps,
  managementTabs,
  contextLinks,
}: {
  base: string;
  isDraft: boolean;
  draftSteps?: DraftStepSummary[];
  managementTabs?: WorkspaceTab[];
  contextLinks: WorkspaceTab[];
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname, params]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const activeStep = parseDraftStep(params.get('step') ?? undefined);

  if (isDraft && draftSteps) {
    return (
      <div className="mb-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Draft Setup · Step {activeStep} of {draftSteps.length}
          </p>
          {contextLinks.length > 0 && (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                More tools <span aria-hidden="true">▾</span>
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-10 z-30 min-w-52 rounded-surface border border-slate-200 bg-white p-1.5 shadow-card">
                  {contextLinks.map((link) => (
                    <Link
                      key={link.href}
                      href={`${base}${link.href}`}
                      className="block rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {link.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <nav aria-label="Draft setup steps">
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {draftSteps.map((item) => {
              const current = pathname === base && activeStep === item.step;
              const badge = STATUS_STYLE[item.status];
              return (
                <li key={item.step} className={item.step === 5 ? 'col-span-2 sm:col-span-1' : ''}>
                  <Link
                    href={`${base}?step=${item.step}`}
                    aria-current={current ? 'step' : undefined}
                    className={`flex h-full flex-col justify-between rounded-control border p-2.5 text-left transition ${
                      current
                        ? 'border-indigo-700 bg-indigo-50/80 ring-1 ring-indigo-700'
                        : 'border-slate-200 bg-white hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          current ? 'bg-indigo-700 text-white' : badge.pill
                        }`}
                        title={badge.label}
                      >
                        {item.status === 'complete' && !current ? '✓' : item.step}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.pill}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="mt-2">
                      <p className={`text-xs font-bold sm:text-sm ${current ? 'text-indigo-950' : 'text-slate-900'}`}>
                        {item.label}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-600">{item.detail}</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>
    );
  }

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
      <nav aria-label="Election management" className="tab-scroll flex-1">
        {(managementTabs ?? []).map((tab) => {
          const target = `${base}${tab.href}`;
          const active = pathname === target;
          return (
            <Link
              key={tab.href || 'overview'}
              href={target}
              aria-current={active ? 'page' : undefined}
              className="tab"
            >
              <span>{tab.label}</span>
              {tab.badge ? (
                <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                  {tab.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {contextLinks.length > 0 && (
        <div ref={menuRef} className="relative shrink-0">
          <button
            type="button"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition ${
              contextLinks.some((link) => pathname === `${base}${link.href}`)
                ? 'border-indigo-900 bg-indigo-900 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            Administration <span aria-hidden="true">▾</span>
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-11 z-30 min-w-56 rounded-surface border border-slate-200 bg-white p-1.5 shadow-card">
              {contextLinks.map((link) => {
                const active = pathname === `${base}${link.href}`;
                return (
                  <Link
                    key={link.href}
                    href={`${base}${link.href}`}
                    aria-current={active ? 'page' : undefined}
                    className={`block rounded-lg px-3 py-2 text-sm font-medium ${
                      active ? 'bg-indigo-50 font-semibold text-indigo-900' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
