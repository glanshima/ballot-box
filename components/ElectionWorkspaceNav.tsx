'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { DraftStepProgress } from './DraftStepProgress';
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
        <DraftStepProgress base={base} step={activeStep} steps={draftSteps} />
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
