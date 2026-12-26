import { describe, expect, it } from 'vitest';
import { extractReceiptAmount, extractReceiptAmountEvidence, extractReceiptReference } from '@/lib/payments/receipt-text';

describe('receipt reference extraction', () => {
  it('prioritises the OPay POS Transaction No. over its shorter RRN when OCR reads columns out of order', () => {
    const ocr = 'OPay CARD PAYMENT #16,000.00 Successful pay Opay Date/Time Card number Card Type RRN min Pay Terminal type Description Transaction No. Opay Opay 26/10/2026 05:40 507872******8490 VERVE $299 629904121203 ATM UON ENUGU BR, NG 261026330100771165454343 CUSTOMER COPY REPRINT SUPPORT';
    expect(extractReceiptReference(ocr)).toBe('261026330100771165454343');
  });
  it('extracts the OPay wallet receipt Transaction No. when no Session ID or transfer heading exists', () => {
    const ocr = 'OPay Transaction Receipt #10,000.00 Successful Jul 19th, 2026 18:38:37 Recipient Details GANDEPUUN LANSHIMA OPay 803 210 5862 Sender Details DOOSHIMA ABUR OPay 803****195 Transaction No. 260719010100767959854394';
    expect(extractReceiptReference(ocr)).toBe('260719010100767959854394');
  });
  it('recognises common reference labels and variants', () => {
    const values = [
      'Transaction Reference: 00123456789', 'Transaction Reference Number: 00123456789',
      'Reference: ABC123456', 'Reference Number: ABC123456', 'Reference No: ABC123456',
      'Reference No.: ABC123456', 'Reference No. : ABC123456', 'Reference No.\nABC123456',
      'Transaction Ref: 00123456789', 'Transaction ID: 00123456789', 'Transaction No: 00123456789',
      'Txn Ref: 00123456789', 'Payment Reference: 00123456789', 'Payment ID: 00123456789',
      'Receipt No: RC-12345', 'Cash receipt No: RC-12345', 'Teller No: 123456789',
      'Bank Reference: 123456789', 'Transfer Reference: 123456789', 'Retrieval Reference: 123456789',
      'RRR: 123456789012', 'RRN: 123456789012', 'UTR: 123456789012',
      'Session ID: 123456789012', 'Session Reference: 123456789012', 'NIP Session ID: 123456789012',
    ];
    for (const receipt of values) expect(extractReceiptReference(receipt), receipt).not.toBeNull();
  });
  it('preserves leading zeroes and rejects competing identifiers', () => {
    expect(extractReceiptReference('Reference: 00123456789')).toBe('00123456789');
    expect(extractReceiptReference('Receipt No: RC-12/345-AB')).toBe('RC-12/345-AB');
    expect(extractReceiptReference('Reference: ABC1234\nReceipt No: DEF5678')).toBeNull();
  });
  it('handles OCR whitespace and line breaks', () => {
    expect(extractReceiptReference('Receipt Number\nRC-12345')).toBe('RC-12345');
    expect(extractReceiptReference('Transaction\u00a0No. :\n00123456789')).toBe('00123456789');
  });
});

describe('receipt amount extraction', () => {
  it('recognises the OPay transfer amount when Vision merges the heading and amount or reads Naira as #', () => {
    for (const ocr of [
      'OPay Transaction Receipt\\nTRANSFER TO BANK\\n₦20,000.00\\nSuccessful',
      'OPay Transaction Receipt TRANSFER TO BANK #20,000.00 Successful',
    ]) {
      expect(extractReceiptAmountEvidence(ocr)).toMatchObject({
        amount: '20000.00', label: 'TRANSFER TO BANK',
      });
    }
  });
  it('recognises the unlabelled prominent amount on an OPay wallet receipt when Naira is read as #', () => {
    const ocr = 'OPay Transaction Receipt\\n#10,000.00\\nSuccessful\\nTransaction No. 260719010100767959854394';
    expect(extractReceiptAmountEvidence(ocr)).toMatchObject({
      amount: '10000.00', label: 'Standalone currency amount', raw: '#10,000.00',
    });
  });
  it('recognises OPay POS amounts when Vision misreads the Naira symbol as #', () => {
    const ocr = 'OPay CARD PAYMENT #16,000.00 Successful pay Opay Date/Time Card number';
    expect(extractReceiptAmount(ocr)).toBe('16000.00');
    expect(extractReceiptAmountEvidence(ocr)).toMatchObject({
      amount: '16000.00', label: 'CARD PAYMENT', raw: '#16,000.00'
    });
  });
  it('recognises Naira symbol, N, NGN and suffix currency formats', () => {
    for (const value of ['₦20,000.00', '₦ 20,000.00', 'N20,000.00', 'N 20,000.00', 'NGN20,000.00', 'NGN 20,000.00', '20,000.00 NGN']) {
      expect(extractReceiptAmount('Amount Paid: ' + value), value).toBe('20000.00');
    }
  });
  it('recognises labelled amounts and pads whole Naira to two decimals', () => {
    expect(extractReceiptAmount('Amount Paid: NGN 25,000.00')).toBe('25000.00');
    expect(extractReceiptAmount('Transaction Amount\n₦50,000')).toBe('50000.00');
    expect(extractReceiptAmount('Transfer Amount: 125000 NGN')).toBe('125000.00');
    expect(extractReceiptAmount('Total Amount = 1,250.50')).toBe('1250.50');
    expect(extractReceiptAmount('Amount Paid\n25,000.00')).toBe('25000.00');
    expect(extractReceiptAmount('Amount (NGN): 20,000.00')).toBe('20000.00');
    expect(extractReceiptAmount('Total Paid: ₦20,000.00')).toBe('20000.00');
  });
  it('does not select fees, balances or unlabelled numbers', () => {
    expect(extractReceiptAmount('Account Number: 1234567890\nBalance: 80000')).toBeNull();
    expect(extractReceiptAmount('Reference: 1234567890\n₦25,000')).toBeNull();
    expect(extractReceiptAmount('Amount Paid: 20,000.00\nTransfer Fee: 100.00')).toBe('20000.00');
    expect(extractReceiptAmount('Fee Amount: 100.00')).toBeNull();
    expect(extractReceiptAmount('Transaction Fee Amount: 100.00')).toBeNull();
    expect(extractReceiptAmount('Balance Amount: 5,000.00')).toBeNull();
    expect(extractReceiptAmount('Debit Amount: 5,000.00')).toBeNull();
    expect(extractReceiptAmount('Credit Amount: 5,000.00')).toBeNull();
    expect(extractReceiptAmount('Beneficiary Amount: 5,000.00')).toBeNull();
  });
  it('rejects conflicting candidates, malformed grouping and zero', () => {
    expect(extractReceiptAmount('Amount Paid: 25,000\nTotal Amount: 25,500')).toBeNull();
    expect(extractReceiptAmount('Amount: 25,00')).toBeNull();
    expect(extractReceiptAmount('Amount: 0')).toBeNull();
  });
  it('retains label, raw amount and the source evidence line', () => {
    expect(extractReceiptAmountEvidence('Amount Paid: NGN 20,000.00')).toEqual({
      amount:'20000.00', label:'Amount Paid', raw:'NGN 20,000.00', evidence:'Amount Paid: NGN 20,000.00'
    });
  });
});
