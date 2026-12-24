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

  it('verifies the current timestamped Paystack-Signature format', () => {
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'order-ref-123456' } });
    const timestamp = '1760270400';
    const secret = 'whsec_test_example';
    const signature = createHmac('sha512', secret).update(`${timestamp}.${body}`).digest('hex');
    const header = `t=${timestamp},v1=whk_example:${signature}`;
    expect(verifyPaystackWebhookSignature(body, header, { signingSecret: secret, nowSeconds: Number(timestamp) })).toBe(true);
  });

  it('supports the legacy X-Paystack-Signature during migration', () => {
    const body = '{"event":"charge.success"}';
    const secret = 'sk_test_example';
    const signature = createHmac('sha512', secret).update(body).digest('hex');
    expect(verifyPaystackWebhookSignature(body, signature, { secretKey: secret })).toBe(true);
  });

  it('rejects missing, malformed, incorrect, and stale signatures', () => {
    const body = '{"event":"charge.success"}';
    const secret = 'whsec_test_example';
    const timestamp = '1760270400';
    const signature = createHmac('sha512', secret).update(`${timestamp}.${body}`).digest('hex');
    expect(verifyPaystackWebhookSignature(body, null, { signingSecret: secret })).toBe(false);
    expect(verifyPaystackWebhookSignature(body, 'not-a-signature', { signingSecret: secret })).toBe(false);
    expect(verifyPaystackWebhookSignature(body, `t=${timestamp},v1=whk_example:${'0'.repeat(128)}`, { signingSecret: secret, nowSeconds: Number(timestamp) })).toBe(false);
    expect(verifyPaystackWebhookSignature(body, `t=${timestamp},v1=whk_example:${signature}`, { signingSecret: secret, nowSeconds: Number(timestamp) + 301 })).toBe(false);
    expect(verifyPaystackWebhookSignature(body, signature, {})).toBe(false);
  });
});
