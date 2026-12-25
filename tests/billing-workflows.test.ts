import { afterEach, describe, expect, it, vi } from 'vitest';
import { electionEntitlementPrice, formatMoney, parseReceiptAmountToMinorUnits } from '@/lib/payments/pricing';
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

describe('manual receipt amount parsing', () => {
  it('parses Naira major units and keeps comma-separated two-decimal amounts exact', () => {
    for (const value of ['₦20,000.00', '₦ 20,000.00', 'N20,000.00', 'N 20,000.00', 'NGN20,000.00', 'NGN 20,000.00', '20,000.00 NGN', '20,000']) {
      expect(parseReceiptAmountToMinorUnits(value, 'NGN'), value).toBe(2000000);
    }
  });

  it('rejects Naira markers for non-NGN plans', () => {
    for (const value of ['₦20.00', 'N20.00', 'NGN20.00', '20.00 NGN']) {
      expect(parseReceiptAmountToMinorUnits(value, 'USD'), value).toBeNull();
    }
    expect(parseReceiptAmountToMinorUnits('20.00', 'USD')).toBe(2000);
  });

  it('rejects malformed grouping, excess decimals, zero and out-of-range amounts', () => {
    for (const value of ['20,00.00', '0', '0.00', '20,000.001', '2,147,483,648.00', '']) {
      expect(parseReceiptAmountToMinorUnits(value, 'NGN'), value).toBeNull();
    }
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
