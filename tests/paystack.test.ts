import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initializePaystackCheckout, verifyPaystackWebhookSignature } from '@/lib/payments/paystack';

describe('Paystack integration primitives', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('validates checkout values before contacting Paystack', async () => {
    vi.stubEnv('PAYSTACK_SECRET_KEY', 'sk_test_example');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(initializePaystackCheckout({
      email: 'admin@example.test',
      amountMinor: 0,
      currency: 'NGN',
      reference: 'order-ref-123456',
      callbackUrl: 'https://example.test/payment/callback',
    })).rejects.toThrow(/positive whole number/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts a valid Paystack HMAC-SHA512 signature', () => {
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'order-ref-123456' } });
    const signature = createHmac('sha512', 'sk_test_example').update(body).digest('hex');
    expect(verifyPaystackWebhookSignature(body, signature, 'sk_test_example')).toBe(true);
  });

  it('rejects missing, malformed, and incorrect webhook signatures', () => {
    const body = '{"event":"charge.success"}';
    expect(verifyPaystackWebhookSignature(body, null, 'sk_test_example')).toBe(false);
    expect(verifyPaystackWebhookSignature(body, 'not-a-signature', 'sk_test_example')).toBe(false);
    expect(verifyPaystackWebhookSignature(body, '0'.repeat(128), 'sk_test_example')).toBe(false);
    expect(verifyPaystackWebhookSignature(body, 'a'.repeat(128), undefined)).toBe(false);
  });
});
