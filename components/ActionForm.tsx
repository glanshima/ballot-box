'use client';

import { startTransition, useActionState, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ActionState } from '@/lib/action-utils';
import { CopyButton } from './CopyButton';
import { ShareLinkButton } from './ShareLinkButton';
import { ErrorMessage } from './ErrorMessage';
import { mailtoHref } from '@/lib/mailto';

type Props = {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children?: ReactNode;
  className?: string;
  submitLabel?: string;
  submitClass?: string;
  /** Confirmation text shown in an accessible modal before submitting */
  confirm?: string;
  /** clear inputs (and remount children, e.g. image uploaders) after a successful save */
  resetOnSuccess?: boolean;
  /** Show native and direct share actions for a generated link. */
  warnUnsaved?: boolean;
  shareLink?: { title: string; message: string; email?: string | null; phone?: string | null; emailField?: string; phoneField?: string; organizationName?: string | null; organizationEmail?: string | null };
};

/**
 * Wraps a server action with pending state and inline error/success messages.
 * Submits via startTransition (not <form action>) so React does not wipe the
 * user's input when the action returns a validation error.
 */
export function ActionForm({ action, children, className, submitLabel, submitClass = 'btn btn-primary', confirm, resetOnSuccess, warnUnsaved = false, shareLink }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  const [resetKey, setResetKey] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [pendingFd, setPendingFd] = useState<FormData | null>(null);
  const [shareEmail, setShareEmail] = useState<string | null>(shareLink?.email ?? null);
  const [sharePhone, setSharePhone] = useState<string | null>(shareLink?.phone ?? null);
  const [dirty, setDirty] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const dialogTitleId = useId();

  useEffect(() => {
    setDismissed(false);
    if (state?.ok) {
      setDirty(false);
      window.dispatchEvent(new CustomEvent('ballotbox:form-saved', { detail: { form: formRef.current } }));
      if (resetOnSuccess) setResetKey((k) => k + 1);
    }
  }, [state, resetOnSuccess]);

  useEffect(() => {
    if (!warnUnsaved || !dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [warnUnsaved, dirty]);

  useEffect(() => {
    if (!pendingFd) return;
    confirmBtnRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingFd(null);
      if (e.key === 'Tab') {
        const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-labelledby]');
        const items = dialog ? Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')) : [];
        if (items.length) {
          const first = items[0], last = items[items.length - 1];
          if (first && last && e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (first && last && !e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      openerRef.current?.focus();
      openerRef.current = null;
    };
  }, [pendingFd]);

  const visible = state && !dismissed ? state : null;
  const isDanger = submitClass.includes('btn-danger');

  return (
    <>
      <form
        ref={formRef}
        className={className}
        onChange={() => { if (warnUnsaved) setDirty(true); }}
        onInput={() => { if (warnUnsaved) setDirty(true); }}
        onClick={(event) => {
          if (warnUnsaved && (event.target as HTMLElement).closest('button')) setDirty(true);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          if (shareLink?.emailField) setShareEmail(String(fd.get(shareLink.emailField) ?? '').trim() || null);
          if (shareLink?.phoneField) setSharePhone(String(fd.get(shareLink.phoneField) ?? '').trim() || null);
          if (confirm) {
            openerRef.current = document.activeElement as HTMLElement | null;
            setPendingFd(fd);
            return;
          }
          startTransition(() => formAction(fd));
        }}
      >
        <div key={resetKey} className="contents">{children}</div>
        {submitLabel && (
          <button type="submit" disabled={pending} className={submitClass}>
            {pending ? 'Working…' : submitLabel}
          </button>
        )}
        {visible?.error && (
          <div className="mt-2 flex items-start gap-2">
            <div className="flex-1"><ErrorMessage message={visible.error} title={visible.title} nextStep={visible.nextStep} whereToGo={visible.whereToGo} contact={visible.contact} referenceId={visible.referenceId} severity={visible.severity} operationMayHaveChanged={visible.operationMayHaveChanged} /></div>
            <button type="button" onClick={() => setDismissed(true)} className="text-red-800/70 hover:text-red-900" aria-label="Dismiss">×</button>
          </div>
        )}
        {visible?.ok && visible.message && (
          <div role="status" className="mt-2 flex items-start gap-2 rounded-md bg-green-50 px-3 py-2 text-sm text-green-900">
            <p className="flex-1">{visible.message}</p>
            <button type="button" onClick={() => setDismissed(true)} className="text-green-900/70 hover:text-green-950" aria-label="Dismiss">×</button>
          </div>
        )}
        {visible?.ok && visible.link && (
          <div className="mt-2 space-y-2">
            <div className="flex gap-2">
              <input readOnly value={visible.link} className="input min-w-0" aria-label="One-time link" onFocus={(e) => e.currentTarget.select()} />
              <CopyButton value={visible.link} />
              {shareLink && <ShareLinkButton url={visible.link} title={shareLink.title} message={shareLink.message} />}
            </div>
            {shareLink && (
              <div className="flex flex-wrap gap-2" aria-label="Share link options">
                <a className="btn btn-secondary btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/${(sharePhone ?? shareLink.phone)?.replace(/\D/g, '') ?? ''}?text=${encodeURIComponent(`${shareLink.message}\n${visible.link}`)}`}>WhatsApp</a>
                {(sharePhone ?? shareLink.phone) && <a className="btn btn-secondary btn-sm" href={`sms:${sharePhone ?? shareLink.phone}?body=${encodeURIComponent(`${shareLink.message}\n${visible.link}`)}`}>SMS</a>}
                <a className="btn btn-secondary btn-sm" href={mailtoHref({ to: shareEmail ?? shareLink.email, subject: shareLink.title, message: shareLink.message, link: visible.link, organizationName: shareLink.organizationName, organizationEmail: shareLink.organizationEmail })}>Email</a>
              </div>
            )}
          </div>
        )}
      </form>

      {pendingFd && confirm && (
        <div
          className="motion-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby={dialogTitleId}
          onClick={() => setPendingFd(null)}
        >
          <div
            className="motion-modal-panel w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id={dialogTitleId} className="text-lg font-bold text-slate-900">
              Please confirm
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{confirm}</p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setPendingFd(null)}
              >
                Cancel
              </button>
              <button
                ref={confirmBtnRef}
                type="button"
                className={isDanger ? 'btn btn-danger' : 'btn btn-primary'}
                onClick={() => {
                  const fd = pendingFd;
                  setPendingFd(null);
                  startTransition(() => formAction(fd));
                }}
              >
                {submitLabel ?? 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
