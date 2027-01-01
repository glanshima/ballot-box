'use client';

import Link from 'next/link';
import { startTransition, useState } from 'react';
import { useActionState } from 'react';
import type { ActionState } from '@/lib/action-utils';
import { resetPassword } from '@/lib/actions/password-reset';

const MIN_PASSWORD_LENGTH = 6;
const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S+$/;

function VisibilityToggle({ visible, onToggle, labelledBy }: {
  visible: boolean;
  onToggle: () => void;
  labelledBy: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={visible}
      aria-label={visible ? 'Hide password' : 'Show password'}
      aria-describedby={labelledBy}
      className="absolute right-3 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-sm font-medium text-indigo-800 hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700"
    >
      {visible ? 'Hide' : 'Show'}
    </button>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(resetPassword, null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const passwordError = password.length > 0 && password.length < MIN_PASSWORD_LENGTH
    ? 'Use at least 6 characters for your password.'
    : password.length > 0 && !PASSWORD_PATTERN.test(password)
      ? 'Include at least one letter, one number, and one symbol. Do not use spaces.'
      : '';
  const confirmError = confirm.length > 0 && confirm !== password
    ? 'The passwords do not match.'
    : '';
  const canSubmit = password.length >= MIN_PASSWORD_LENGTH && password.length <= 200 && PASSWORD_PATTERN.test(password) && confirm === password;

  return (
    <>
      {state?.ok ? (
        <p role="status" className="card text-sm text-green-800">
          {state.message}{' '}
          <Link className="text-indigo-800 hover:underline" href="/">Go to sign in</Link>
        </p>
      ) : (
        <form
          noValidate
          className="card space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setSubmitted(true);
            if (!canSubmit || pending) return;
            const fd = new FormData(event.currentTarget);
            startTransition(() => formAction(fd));
          }}
        >
          <input type="hidden" name="token" value={token} />
          <div>
            <label htmlFor="password" className="label">New password (minimum 6 characters)</label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                className="input pr-16"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={Boolean(passwordError || (submitted && !canSubmit && password.length === 0))}
                aria-describedby="password-help password-error"
              />
              <VisibilityToggle visible={showPassword} onToggle={() => setShowPassword((value) => !value)} labelledBy="password" />
            </div>
            <p id="password-help" className="mt-1 text-xs text-slate-600">Use 6–200 characters, including at least one letter, one number, and one symbol. No spaces.</p>
            {(passwordError || (submitted && password.length < MIN_PASSWORD_LENGTH)) && (
              <p id="password-error" role="alert" className="mt-1 text-sm text-red-700">{passwordError || 'Use at least 6 characters for your password.'}</p>
            )}
          </div>
          <div>
            <label htmlFor="confirm" className="label">Confirm new password</label>
            <div className="relative">
              <input
                id="confirm"
                name="confirm"
                type={showConfirm ? 'text' : 'password'}
                className="input pr-16"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                aria-invalid={Boolean(confirmError || (submitted && confirm !== password))}
                aria-describedby="confirm-error"
              />
              <VisibilityToggle visible={showConfirm} onToggle={() => setShowConfirm((value) => !value)} labelledBy="confirm" />
            </div>
            {(confirmError || (submitted && confirm !== password)) && (
              <p id="confirm-error" role="alert" className="mt-1 text-sm text-red-700">The passwords do not match. Check both entries and try again.</p>
            )}
          </div>
          {state?.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
          <button type="submit" disabled={pending} className="btn btn-primary w-full">
            {pending ? 'Setting password…' : 'Set new password'}
          </button>
        </form>
      )}
      {!state?.ok && <p className="mt-4 text-sm"><Link className="text-indigo-800 hover:underline" href="/">Go to sign in</Link></p>}
    </>
  );
}
