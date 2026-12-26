import { afterEach, describe, expect, it, vi } from 'vitest';
import { readBillingReceipt } from '@/lib/payments/receipt-ocr';
import { extractReceiptAmountEvidence, extractReceiptReference } from '@/lib/payments/receipt-text';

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
          text: 'Transaction Reference: ABC123456\nAmount Paid: NGN 20,000.00',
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

  it('extracts the prominent standalone naira amount on an OPay-style transfer receipt', async () => {
    vi.stubEnv('GOOGLE_CLOUD_VISION_API_KEY', 'test-vision-key');
    const receiptText = [
      'OPay Transaction Receipt',
      'TRANSFER TO BANK',
      '₦20,000.00',
      'Successful',
      'Date/Time 11/10/2026 21:18',
      'SessionID 100004261011201851173996147230',
      'Transaction No. 261011020100187443530814',
    ].join('\n');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      responses: [{ fullTextAnnotation: { text: receiptText } }],
    }), { status: 200 })));

    await expect(readBillingReceipt(Buffer.from('opay-receipt'))).resolves.toMatchObject({
      reference: '261011020100187443530814',
      amount: '20000.00',
      amountLabel: 'Standalone currency amount',
      amountRaw: '₦20,000.00',
      amountEvidence: '₦20,000.00',
    });
  });

  it('extracts the amount and Transaction No. from the exact OPay card-payment receipt OCR', async () => {
    vi.stubEnv('GOOGLE_CLOUD_VISION_API_KEY', 'test-vision-key');
    const receiptText = 'Pay Transaction Receipt OPAY CARD PAYMENT #16,000.00 Successful pay Opay Date/Time Card number Card Type RRN min Pay Terminal type Description Transaction No. Opay Opay 26/10/2026 05:40 507872******8490 VERVE $299 629904121203 ATM UON ENUGU BR, NG 261026330100771165454343 CUSTOMER COPY REPRINT SUPPORT pos-service@opay-inc.com 07008888329 pay';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      responses: [{ fullTextAnnotation: { text: receiptText } }],
    }), { status: 200 })));

    await expect(readBillingReceipt(Buffer.from('opay-card-receipt'))).resolves.toMatchObject({
      reference: '261026330100771165454343',
      amount: '16000.00',
      amountLabel: 'CARD PAYMENT',
      amountRaw: '#16,000.00',
      amountEvidence: expect.stringContaining('CARD PAYMENT #16,000.00'),
    });
  });

  it('extracts the exact OPay bank-transfer receipt even when OCR separates or flattens its fields', async () => {
    vi.stubEnv('GOOGLE_CLOUD_VISION_API_KEY', 'test-vision-key');
    const receiptText = 'OPay Transaction Receipt TRANSFER TO BANK #20,000.00 Successful Date/Time 11/10/2026 21:18 Sender Details GANDEPUUN LANSHIMA OPay|8032****62 Recipient Details UGWUANYI ROMANUS ONYEKA FCMB 1534****10 SessionID 100004261011201851173996147230 Transaction No. 261011020100187443530814 CUSTOMER COPY REPRINT';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      responses: [{ fullTextAnnotation: { text: receiptText } }],
    }), { status: 200 })));

    await expect(readBillingReceipt(Buffer.from('opay-bank-transfer'))).resolves.toMatchObject({
      reference: '261011020100187443530814',
      amount: '20000.00',
      amountLabel: 'TRANSFER TO BANK',
      amountRaw: '#20,000.00',
    });
  });

  it('recovers the OPay transfer transaction number when Vision separates the label from the identifiers', async () => {
    vi.stubEnv('GOOGLE_CLOUD_VISION_API_KEY', 'test-vision-key');
    const receiptText = 'OPay Transaction Receipt TRANSFER TO BANK 20,000.00 Successful Date/Time 11/10/2026 21:18 Sender Details GANDEPUUN LANSHIMA OPay|8032****62 Recipient Details UGWUANYI ROMANUS ONYEKA FCMB 1534****10 SessionID Transaction No. CUSTOMER COPY REPRINT 100004261011201851173996147230 261011020100187443530814';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      responses: [{ fullTextAnnotation: { text: receiptText } }],
    }), { status: 200 })));

    await expect(readBillingReceipt(Buffer.from('opay-bank-transfer-column-order'))).resolves.toMatchObject({
      reference: '261011020100187443530814',
      amount: '20000.00',
    });
  });

  it('prefers Transaction No. over SessionID when both are present', () => {
    const text = [
      'SessionID 100004261011201851173996147230',
      'Transaction No. 261011020100187443530814',
    ].join('\n');
    expect(extractReceiptReference(text)).toBe('261011020100187443530814');
  });

  it('does not guess when two equally ranked transaction references conflict', () => {
    const text = [
      'Transaction No. 261011020100187443530814',
      'Transaction Reference: ABC123456',
    ].join('\n');
    expect(extractReceiptReference(text)).toBeNull();
  });

  it('does not guess between multiple standalone currency amounts', () => {
    expect(extractReceiptAmountEvidence('₦20,000.00\n₦5,000.00')).toBeNull();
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
