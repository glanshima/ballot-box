import { afterEach, describe, expect, it, vi } from 'vitest';
import { electionEntitlementPrice, formatMoney } from '@/lib/payments/pricing';
import { fetchRefund, initiateFullRefund } from '@/lib/payments/refunds';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('billing prices', () => {
  it('requires a positive integer price and currency', () => {
    vi.stubEnv('ELECTION_ENTITLEMENT_AMOUNT_MINOR', '0');
    vi.stubEnv('ELECTION_ENTITLEMENT_CURRENCY', 'NGN');
    expect(electionEntitlementPrice()).toBeNull();
    vi.stubEnv('ELECTION_ENTITLEMENT_AMOUNT_MINOR', '12500000');
    expect(electionEntitlementPrice()).toEqual({ amountMinor: 12500000, currency: 'NGN' });
    expect(formatMoney(12500000, 'NGN')).toContain('₦');
  });
});

describe('Paystack refunds', () => {
  it('submits a full refund with the saved reference', async () => {
    vi.stubEnv('PAYSTACK_SECRET_KEY', 'sk_test_example');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: true, data: { reference: 'bbx-refund-123', status: 'pending' } }) });
    vi.stubGlobal('fetch', fetchMock);
    await expect(initiateFullRefund('payment-ref-123', 'bbx-refund-123', 'Duplicate purchase')).resolves.toMatchObject({ status: 'pending' });
    expect(fetchMock).toHaveBeenCalledWith('https://api.paystack.co/refund', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ transaction: 'payment-ref-123', reference: 'bbx-refund-123', merchant_note: 'Duplicate purchase' }),
    }));
  });

  it('reads the existing refund by reference', async () => {
    vi.stubEnv('PAYSTACK_SECRET_KEY', 'sk_test_example');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: true, data: [{ reference: 'bbx-refund-123', status: 'processed' }] }) });
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchRefund('bbx-refund-123')).resolves.toMatchObject({ status: 'processed' });
    expect(fetchMock).toHaveBeenCalledWith('https://api.paystack.co/refund?reference=bbx-refund-123', expect.objectContaining({ method: 'GET' }));
  });
});
