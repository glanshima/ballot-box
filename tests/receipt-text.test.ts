import { describe, expect, it } from 'vitest';
import { extractReceiptReference } from '@/lib/payments/receipt-text';

describe('receipt reference extraction', () => {
  it('reads labelled references while retaining leading zeroes', () => {
    expect(extractReceiptReference('Transaction Reference: 00123456789')).toBe('00123456789');
    expect(extractReceiptReference('Transaction No: 00123456789')).toBe('00123456789');
    expect(extractReceiptReference('Transaction No.: 00123456789')).toBe('00123456789');
    expect(extractReceiptReference('Transaction Number: 00123456789')).toBe('00123456789');
    expect(extractReceiptReference('Receipt No: RC-12345')).toBe('RC-12345');
    expect(extractReceiptReference('Receipt No.: RC-12345')).toBe('RC-12345');
    expect(extractReceiptReference('Receipt Number: RC-12345')).toBe('RC-12345');
    expect(extractReceiptReference('Cash receipt No: RC-12345')).toBe('RC-12345');
  });
  it('ignores unrelated amounts and account numbers', () => {
    expect(extractReceiptReference('Account number: 1234567890\nAmount: 50000')).toBeNull();
  });
  it('rejects ambiguous references', () => {
    expect(extractReceiptReference('Reference: ABC1234\nReceipt No: DEF5678')).toBeNull();
    expect(extractReceiptReference('Reference: ABC1234\nReference: ABC1234')).toBe('ABC1234');
  });
});
