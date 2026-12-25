'use server';

import { randomUUID } from 'node:crypto';
import { AppError } from '@/lib/action-utils';
import { requireSystemAdminOrganisationAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { billingReceipts } from '@/lib/db/schema';
import { MAX_RECEIPT_BYTES, RECEIPT_IMAGE_TYPES, readBillingReceipt } from '@/lib/payments/receipt-ocr';

export type ReceiptScanResult =
  | { ok: true; receiptId: string; reference: string | null; amount: string | null; scanMessage?: string }
  | { ok: false; error: string };

export async function scanBillingReceipt(organisationId: string, form: FormData): Promise<ReceiptScanResult> {
  try {
    const actor = await requireSystemAdminOrganisationAction(organisationId, 'organisation.payments.manage');
    const file = form.get('receipt');
    if (!(file instanceof File) || !RECEIPT_IMAGE_TYPES.includes(file.type) || file.size < 1 || file.size > MAX_RECEIPT_BYTES) {
      return { ok: false, error: 'Choose a JPEG, PNG or WebP image up to 2 MB.' };
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    let reference: string | null = null;
    let amount: string | null = null;
    let scanMessage: string | undefined;
    try {
      ({ reference, amount } = await readBillingReceipt(bytes));
      if (!reference && !amount) scanMessage = 'We could not identify the reference or amount automatically. Enter both from the receipt.';
      else if (!reference) scanMessage = 'The amount was read, but the reference could not be identified. Enter the reference manually.';
      else if (!amount) scanMessage = 'The reference was read, but the amount could not be identified. Enter the amount manually.';
    } catch (error) {
      scanMessage = error instanceof Error ? error.message : 'Automatic receipt extraction was unsuccessful.';
    }
    const receiptId = randomUUID();
    await getDb().insert(billingReceipts).values({
      id: receiptId, organisationId, uploadedByAdminId: actor.id, reference: reference ?? '',
      contentType: file.type, contentBase64: bytes.toString('base64'),
    });
    return { ok: true, receiptId, reference, amount, ...(scanMessage ? { scanMessage } : {}) };
  } catch (error) {
    return { ok: false, error: error instanceof AppError ? error.message : 'The receipt could not be saved. Please try again.' };
  }
}
