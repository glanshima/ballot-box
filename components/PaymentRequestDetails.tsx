'use client';

import { useRouter } from 'next/navigation';
import { markManualPaymentViewed } from '@/lib/actions/billing-operations';

export function PaymentRequestDetails({
  orderId, isNew, children,
}: {
  orderId: string;
  isNew: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  async function handleToggle(event: React.SyntheticEvent<HTMLDetailsElement>) {
    if (!event.currentTarget.open || !isNew) return;
    try {
      await markManualPaymentViewed(orderId);
      router.refresh();
    } catch {
      // Keep the request visible as NEW if recording the view failed.
    }
  }

  return (
    <details onToggle={handleToggle} className="rounded-lg border border-slate-200 p-3">
      {children}
    </details>
  );
}
