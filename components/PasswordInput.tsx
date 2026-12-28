'use client';

import { useState, type InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  toggleLabel?: string;
};

/** Password input with an accessible show/hide control. */
export function PasswordInput({ className = '', toggleLabel = 'password', ...props }: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={visible ? 'text' : 'password'} className={`input pr-16 ${className}`.trim()} />
      <button
        type="button"
        onClick={() => setVisible((value) => !value)}
        aria-pressed={visible}
        aria-label={visible ? `Hide ${toggleLabel}` : `Show ${toggleLabel}`}
        className="absolute right-3 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-sm font-medium text-indigo-800 hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700"
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}
