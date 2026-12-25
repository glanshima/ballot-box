import { describe, expect, it } from 'vitest';
import { extractReceiptAmount, extractReceiptReference } from '@/lib/payments/receipt-text';

describe('receipt reference extraction', () => {
  it('recognises common receipt and transaction label formats', () => {
    const labels = [
      'Transaction Reference: 00123456789', 'Transaction Reference Number: 00123456789',
      'Reference: ABC123456', 'Reference Number: ABC123456', 'Reference No: ABC123456',
      'Reference No.: ABC123456', 'Reference No. : ABC123456', 'Reference No.\nABC123456',
      'Transaction Ref: 00123456789', 'Transaction ID: 00123456789', 'Transaction No: 00123456789',
      'Transaction Number: 00123456789', 'Txn Ref: 00123456789', 'Txn ID: 00123456789',
      'Payment Reference: 00123456789', 'Payment ID: 00123456789', 'Payment No.: 00123456789',
      'Receipt No: RC-12345', 'Receipt Number: RC-12345', 'Receipt ID: RC-12345',
      'Cash receipt No: RC-12345', 'Teller No: 123456789', 'Bank Reference: 123456789',
      'Bank Transfer Ref: 123456789', 'Transfer Reference: 123456789', 'Transfer ID: 123456789',
      'Retrieval Reference: 123456789', 'RRR: 123456789012', 'RRN: 123456789012',
      'UTR: 123456789012', 'Session ID: 123456789012', 'Session Reference: 123456789012',
      'NIP Session ID: 123456789012',
    ];
    for (const receipt of labels) expect(extractReceiptReference(receipt), receipt).not.toBeNull();
  });

  it('handles OCR line breaks and unusual whitespace', () => {
    expect(extractReceiptReference('Receipt Number\nRC-12345')).toBe('RC-12345');
    expect(extractReceiptReference('Transaction\u00a0No. :\n00123456789')).toBe('00123456789');
  });

  it('preserves leading zeroes and reference punctuation', () => {
    expect(extractReceiptReference('Transaction Reference: 00123456789')).toBe('00123456789');
    expect(extractReceiptReference('Receipt No: RC-12/345-AB')).toBe('RC-12/345-AB');
  });

  it('ignores unrelated numbers and rejects ambiguous references', () => {
    expect(extractReceiptReference('Account number: 1234567890\nAmount: 50000')).toBeNull();
    expect(extractReceiptReference('Reference: ABC1234\nReceipt No: DEF5678')).toBeNull();
    expect(extractReceiptReference('Reference: ABC1234\nReference: ABC1234')).toBe('ABC1234');
  });
});

describe('receipt amount extraction', () => {
  it('recognises Naira symbol, N, NGN and suffix currency formats', () => {
    for (const value of ['₦20,000.00', '₦ 20,000.00', 'N20,000.00', 'N 20,000.00', 'NGN20,000.00', 'NGN 20,000.00', '20,000.00 NGN']) {
      expect(extractReceiptAmount('Amount Paid: ' + value), value).toBe('20000.00');
    }
  });

  it('recognises common labelled amounts and OCR line breaks', () => {
    expect(extractReceiptAmount('Amount Paid: NGN 25,000.00')).toBe('25000.00');
    expect(extractReceiptAmount('Transaction Amount\n₦50,000')).toBe('50000');
    expect(extractReceiptAmount('Transfer Amount: 125000 NGN')).toBe('125000');
    expect(extractReceiptAmount('Total Amount = 1,250.50')).toBe('1250.50');
    expect(extractReceiptAmount('Amount Paid\n25,000.00')).toBe('25000.00');
    expect(extractReceiptAmount('Amount (NGN): 20,000.00')).toBe('20000.00');
  });

  it('does not guess from unlabelled amounts, account details or fee/balance rows', () => {
    expect(extractReceiptAmount('Account Number: 1234567890\nBalance: 80000')).toBeNull();
    expect(extractReceiptAmount('Reference: 1234567890\n₦25,000')).toBeNull();
    expect(extractReceiptAmount('Amount Paid: 20,000.00\nTransfer Fee: 100.00')).toBe('20000.00');
    expect(extractReceiptAmount('Fee Amount: 100.00')).toBeNull();
    expect(extractReceiptAmount('Transaction Fee Amount: 100.00')).toBeNull();
    expect(extractReceiptAmount('Amount Paid: 20,000.00\\nAccount Balance: 5,000.00')).toBe('20000.00');
  });

  it('rejects conflicting labelled amounts, malformed grouping and zero', () => {
    expect(extractReceiptAmount('Amount Paid: 25,000\nTotal: 25,500')).toBeNull();
    expect(extractReceiptAmount('Amount: 25,00')).toBeNull();
    expect(extractReceiptAmount('Amount: 0')).toBeNull();
  });
});
