'use client';

import { useRef } from 'react';

export function PinCodeInput({ value, onChange, length, pattern, label, autoComplete = 'new-password' }: {
  value: string; onChange: (value: string) => void; length: number; pattern: 'numeric' | 'alphanumeric'; label: string; autoComplete?: string;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  if (pattern === 'alphanumeric') return <input className="input min-h-12 font-mono text-lg tracking-[0.25em]" aria-label={label} inputMode="text" autoCapitalize="characters" autoComplete={autoComplete} spellCheck={false} minLength={length} maxLength={length} pattern={`[A-Za-z0-9]{${length}}`} required value={value} onChange={(e) => onChange(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, length))} />;
  const cells = Array.from({ length }, (_, index) => value[index]?.trim() ?? '');
  function setDigit(index: number, raw: string) {
    const pasted = raw.replace(/\D/g, '').slice(0, length);
    if (pasted.length > 1) {
      onChange(pasted);
      refs.current[Math.min(pasted.length, length) - 1]?.focus();
      return;
    }
    const next = [...cells]; next[index] = pasted;
    onChange(next.map((cell) => cell || ' ').join(''));
    if (pasted && index < length - 1) refs.current[index + 1]?.focus();
  }
  return <div role="group" aria-label={label} className="flex justify-center gap-1.5 sm:gap-2">
    {cells.map((digit, i) => <input key={i} ref={(el) => { refs.current[i] = el; }} className="input h-12 w-8 max-w-11 px-0 text-center font-mono text-xl tracking-normal sm:h-14 sm:w-11" type="text" inputMode="numeric" autoComplete={autoComplete} pattern="[0-9]" maxLength={length} required aria-label={`${label}, digit ${i + 1} of ${length}`} value={digit} onChange={(e) => setDigit(i, e.target.value)} onPaste={(e) => { e.preventDefault(); setDigit(i, e.clipboardData.getData('text')); }} onKeyDown={(e) => { if (e.key === 'Backspace' && !digit && i > 0) refs.current[i - 1]?.focus(); else if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus(); else if (e.key === 'ArrowRight' && i < length - 1) refs.current[i + 1]?.focus(); }} />)}
  </div>;
}
