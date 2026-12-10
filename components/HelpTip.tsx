'use client';

import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

type Point = { top: number; left: number; ready: boolean };

/** Small click/tap help popover that floats above page content instead of expanding its parent. */
export function HelpTip({
  label,
  ariaLabel,
  openOnHover = false,
  dark = false,
  children,
}: {
  label: string;
  ariaLabel?: string;
  openOnHover?: boolean;
  dark?: boolean;
  children: string;
}) {
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const open = pinnedOpen || (openOnHover && (hovered || focused));
  const [mounted, setMounted] = useState(false);
  const [transitionActive, setTransitionActive] = useState(false);
  const [point, setPoint] = useState<Point>({ top: 0, left: 0, ready: false });
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = window.requestAnimationFrame(() => setTransitionActive(true));
      return () => window.cancelAnimationFrame(frame);
    }
    setTransitionActive(false);
    const timeout = window.setTimeout(() => setMounted(false), 160);
    return () => window.clearTimeout(timeout);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (!rootRef.current?.contains(event.target) && !popoverRef.current?.contains(event.target)) {
        setPinnedOpen(false);
        setHovered(false);
        setFocused(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setPinnedOpen(false);
        setHovered(false);
        setFocused(false);
        triggerRef.current?.blur();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !mounted) return;
    const place = () => {
      const trigger = triggerRef.current;
      const popover = popoverRef.current;
      if (!trigger || !popover) return;
      const rect = trigger.getBoundingClientRect();
      const margin = 12;
      const width = Math.min(dark ? 300 : 320, window.innerWidth - margin * 2);
      const height = popover.offsetHeight;
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
      const below = rect.bottom + 8;
      const top = below + height <= window.innerHeight - margin
        ? below
        : Math.max(margin, rect.top - height - 8);
      setPoint({ top, left, ready: true });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, mounted, children, dark]);

  return (
    <div
      ref={rootRef}
      className="inline-flex shrink-0 align-middle"
      onMouseEnter={() => { if (openOnHover) setHovered(true); }}
      onMouseLeave={() => { if (openOnHover) setHovered(false); }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-full text-indigo-700 transition-[background-color,transform] duration-150 ease-out hover:bg-indigo-50 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 motion-reduce:transition-none motion-reduce:active:scale-100"
        aria-label={ariaLabel ?? `Help: ${label}`}
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={open ? id : undefined}
        onFocus={() => { if (openOnHover) setFocused(true); }}
        onBlur={() => { if (openOnHover) setFocused(false); }}
        onClick={() => {
          if (pinnedOpen) {
            setHovered(false);
            setFocused(false);
            setPinnedOpen(false);
          } else {
            setPinnedOpen(true);
          }
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9.25" />
          <path d="M9.7 9a2.4 2.4 0 1 1 4.15 1.63c-.94.94-1.85 1.37-1.85 2.87" />
          <path d="M12 16.8h.01" strokeWidth="2.5" />
        </svg>
      </button>
      {mounted && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          id={id}
          role="tooltip"
          aria-hidden={!open}
          className={`fixed z-[100] ${dark ? 'w-[300px] rounded-lg bg-slate-900 text-xs text-slate-50' : 'w-80 rounded-control border border-slate-300 bg-white text-sm text-slate-700'} max-w-[calc(100vw-1.5rem)] p-3 text-left font-normal leading-relaxed shadow-card transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none ${transitionActive && open ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-1 scale-[0.98] opacity-0'}`}
          style={{ top: point.top, left: point.left, visibility: point.ready ? 'visible' : 'hidden', pointerEvents: 'none' }}
        >
          {children}
        </div>,
        document.body,
      )}
    </div>
  );
}
