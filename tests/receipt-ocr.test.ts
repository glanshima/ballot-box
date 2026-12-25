import { afterEach, describe, expect, it, vi } from 'vitest';
import { readBillingReceipt } from '@/lib/payments/receipt-ocr';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Google Vision receipt reading', () => {
  it('returns the reference, normalized amount and original amount evidence', async () => {
    vi.stubEnv('GOOGLE_CLOUD_VISION_API_KEY', 'test-vision-key');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      responses: [{
        fullTextAnnotation: {
          text: 'Transaction Reference: ABC123456\\nAmount Paid: NGN 20,000.00',
        },
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(readBillingReceipt(Buffer.from('receipt-image'))).resolves.toMatchObject({
      reference: 'ABC123456',
      amount: '20000.00',
      amountLabel: 'Amount Paid',
      amountRaw: 'NGN 20,000.00',
      amountEvidence: 'Amount Paid: NGN 20,000.00',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://vision.googleapis.com/v1/images:annotate',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Goog-Api-Key': 'test-vision-key' }),
      }),
    );
  });

  it('keeps the receipt readable when neither field can be extracted', async () => {
    vi.stubEnv('GOOGLE_CLOUD_VISION_API_KEY', 'test-vision-key');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      responses: [{ fullTextAnnotation: { text: 'Thank you for banking with us.' } }],
    }), { status: 200 })));

    await expect(readBillingReceipt(Buffer.from('receipt-image'))).resolves.toMatchObject({
      reference: null,
      amount: null,
      amountLabel: null,
      amountRaw: null,
      amountEvidence: null,
    });
  });

  it('fails safely when Vision is unavailable', async () => {
    vi.stubEnv('GOOGLE_CLOUD_VISION_API_KEY', 'test-vision-key');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network failure')));

    await expect(readBillingReceipt(Buffer.from('receipt-image')))
      .rejects.toThrow('Receipt scanning is temporarily unavailable.');
  });

  it('reports missing Vision configuration without making a request', async () => {
    vi.stubEnv('GOOGLE_CLOUD_VISION_API_KEY', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(readBillingReceipt(Buffer.from('receipt-image')))
      .rejects.toThrow('Receipt scanning is not configured.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
