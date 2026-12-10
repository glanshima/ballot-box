'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  parseDraftStep,
  type DraftStepSummary,
  type WorkspaceTab,
} from '@/lib/election-setup';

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
  const [hoveredStep, setHoveredStep] = useState<number | null>(null);
  const [focusedStep, setFocusedStep] = useState<number | null>(null);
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

        <nav aria-label="Election setup steps" className="rounded-xl border border-slate-200 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <ol className="flex snap-x snap-mandatory gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:grid lg:grid-cols-5 lg:overflow-visible">
            {draftSteps.map((item) => {
              const current = pathname === base && activeStep === item.step;
              const complete = item.status === 'complete';
              const tipId = `draft-step-tip-${item.step}`;
              const showTooltip = hoveredStep !== null
                ? hoveredStep === item.step
                : focusedStep === item.step;
              return (
                <li
                  key={item.step}
                  className="relative min-w-[185px] snap-start lg:min-w-0"
                  onMouseEnter={() => setHoveredStep(item.step)}
                  onMouseLeave={() => setHoveredStep(null)}
                  onFocusCapture={(event) => {
                    setFocusedStep(event.target instanceof HTMLElement && event.target.matches(':focus-visible') ? item.step : null);
                  }}
                  onBlurCapture={() => setFocusedStep(null)}
                >
                  <Link
                    href={`${base}?step=${item.step}`}
                    aria-current={current ? 'step' : undefined}
                    aria-describedby={tipId}
                    className={`flex h-full min-h-[54px] items-center gap-2.5 rounded-lg border-[1.5px] px-3 py-2.5 text-left transition ${
                      current
                        ? 'border-blue-600 bg-blue-50'
                        : 'border-transparent bg-transparent hover:bg-slate-50'
                    }`}
                  >
                    <span className={`inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-xs ${current ? 'bg-blue-700 font-bold text-white' : complete ? 'bg-green-100 font-bold text-green-700' : 'bg-slate-100 font-semibold text-slate-500'}`}>
                      {complete && !current ? '✓' : item.step}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate whitespace-nowrap text-[13px] font-semibold ${current ? 'text-blue-900' : 'text-slate-900'}`}>{item.step === 1 || item.step === 5 ? item.label : item.shortLabel}</span>
                      <span className={`block truncate whitespace-nowrap text-[11.5px] font-medium ${current ? 'text-blue-600' : complete ? 'text-green-700' : 'text-slate-500'}`}>{item.statusCopy}</span>
                    </span>
                  </Link>
                  <span
                    id={tipId}
                    role="tooltip"
                    aria-hidden={!showTooltip}
                    className={`pointer-events-none absolute left-1/2 top-[calc(100%+8px)] z-40 w-60 -translate-x-1/2 rounded-lg bg-slate-900 px-2.5 py-2 text-[11.5px] leading-[1.45] text-slate-50 shadow-[0_10px_15px_-3px_rgba(15,23,42,0.2)] transition-[opacity,transform,visibility] duration-150 ease-out ${showTooltip ? 'visible translate-y-0 opacity-100' : 'invisible translate-y-1 opacity-0'}`}
                  >
                    <span aria-hidden="true" className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-slate-900" />
                    {item.tooltip}
                  </span>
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
