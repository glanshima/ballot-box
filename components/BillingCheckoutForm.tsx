'use client';

import { useActionState } from 'react';
import type { ActionState } from '@/lib/action-utils';
import { formatMoney } from '@/lib/payments/pricing';

export function BillingCheckoutForm({
  action, organisationId, email, plans, disabled,
}: {
  action: (previous: ActionState, data: FormData) => Promise<ActionState>;
  organisationId: string;
  email: string;
  plans: { id: string; name: string; amountMinor: number; currency: string }[];
  disabled?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return <form action={formAction} className="mt-4 space-y-3">
    <input type="hidden" name="organisationId" value={organisationId} />
    <div>
      <label className="label" htmlFor={`billing-plan-${organisationId}`}>Billing plan</label>
      <select className="input max-w-md" id={`billing-plan-${organisationId}`} name="planId" required disabled={disabled || plans.length === 0}>{plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} — {formatMoney(plan.amountMinor, plan.currency)}</option>)}</select>
    </div>
    <div>
      <label className="label" htmlFor={`billing-email-${organisationId}`}>Billing email</label>
      <input className="input max-w-md" id={`billing-email-${organisationId}`} name="email" type="email" required maxLength={254} defaultValue={email} />
    </div>
    <button className="btn btn-primary" type="submit" disabled={pending || disabled || plans.length === 0}>{pending ? 'Preparing checkout…' : 'Buy election entitlement'}</button>
    {state?.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
    {state?.ok && <div className="flex flex-wrap items-center gap-3 text-sm" role="status">
      <p className="text-emerald-800">{state.message}</p>
      {state.link && <a className="btn btn-primary" href={state.link}>Continue to secure checkout</a>}
    </div>}
  </form>;
}
