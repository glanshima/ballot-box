import type { ReactNode } from 'react';
import type { ErrorSeverity } from '@/lib/errors/catalogue';

const TONES: Record<ErrorSeverity, string> = {
  error: 'border-red-300 bg-red-50 text-red-950',
  warning: 'border-amber-300 bg-amber-50 text-amber-950',
  info: 'border-blue-200 bg-blue-50 text-blue-950',
};

export function ErrorMessage({ message, title, nextStep, whereToGo, contact, referenceId, severity = 'error', operationMayHaveChanged, children }: {
  message: string; title?: string; nextStep?: string; whereToGo?: string; contact?: string; referenceId?: string; severity?: ErrorSeverity; operationMayHaveChanged?: boolean; children?: ReactNode;
}) {
  return <div role="alert" aria-live="polite" className={`rounded-control border px-4 py-3 text-sm ${TONES[severity]}`}>
    {title && <p className="font-semibold">{title}</p>}
    <p>{message}</p>
    {nextStep && <p className="mt-1"><span className="font-semibold">What to do:</span> {nextStep}</p>}
    {whereToGo && <p className="mt-1"><span className="font-semibold">Where to go:</span> {whereToGo}</p>}
    {contact && <p className="mt-1"><span className="font-semibold">Who to contact:</span> {contact}</p>}
    {operationMayHaveChanged && <p className="mt-1 font-medium">The request may have changed data. Check the current status before repeating it.</p>}
    {referenceId && <p className="mt-1 text-xs">Reference: {referenceId}</p>}
    {children}
  </div>;
}
