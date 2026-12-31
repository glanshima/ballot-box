'use client';

import { useState } from 'react';

type Filter = 'all' | 'new' | 'pending' | 'approved' | 'rejected';

export function PaymentRequestFilterList({
  counts, children,
}: {
  counts: Record<Filter, number>;
  children: React.ReactNode;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const options: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'new', label: 'New' },
    { value: 'pending', label: 'Pending' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
  ];
  const hiddenClass = filter === 'all' ? '' : filter === 'new'
    ? '[&_[data-payment-status]]:hidden [&_[data-payment-status="new"]]:!block'
    : filter === 'pending'
      ? '[&_[data-payment-status]]:hidden [&_[data-payment-status="pending"]]:!block'
      : filter === 'approved'
        ? '[&_[data-payment-status]]:hidden [&_[data-payment-status="approved"]]:!block'
        : '[&_[data-payment-status]]:hidden [&_[data-payment-status="rejected"]]:!block';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" aria-label="Filter payment requests">
        <span className="mr-1 text-xs font-semibold text-slate-600">Incoming requests</span>
        {options.map(option => (
          <button
            key={option.value}
            type="button"
            onClick={() => setFilter(option.value)}
            aria-pressed={filter === option.value}
            className={filter === option.value
              ? 'rounded-full bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white'
              : 'rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700'}
          >
            {option.label} ({counts[option.value]})
          </button>
        ))}
      </div>
      <div className={hiddenClass}>{children}</div>
    </div>
  );
}
