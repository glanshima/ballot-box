type RefundResponse = { reference?: string; status?: string; amount?: number; currency?: string; transaction?: { reference?: string } };

async function refundRequest(path: string, body?: Record<string, unknown>): Promise<RefundResponse | null> {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error('Paystack is not configured.');
  const response = await fetch('https://api.paystack.co' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store', signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => null) as { status?: boolean; data?: RefundResponse | RefundResponse[]; message?: string } | null;
  if (!response.ok || !payload?.status) throw new Error(payload?.message || 'Paystack refund request failed.');
  return Array.isArray(payload.data) ? payload.data[0] ?? null : payload.data ?? null;
}

export function initiateFullRefund(transaction: string, reference: string, reason: string) {
  return refundRequest('/refund', { transaction, reference, merchant_note: reason });
}

export function fetchRefund(reference: string) {
  return refundRequest('/refund?reference=' + encodeURIComponent(reference));
}
