'use server';

import { randomUUID } from 'node:crypto';
import { AppError } from '@/lib/action-utils';
import { requireSystemAdminOrganisationAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { billingReceipts } from '@/lib/db/schema';
import { MAX_RECEIPT_BYTES, RECEIPT_IMAGE_TYPES, readBillingReceipt } from '@/lib/payments/receipt-ocr';

export type ReceiptScanResult =
  | { ok: true; receiptId: string; reference: string | null; scanMessage?: string }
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
    let scanMessage: string | undefined;
    try {
      reference = await readBillingReceipt(bytes);
    } catch (error) {
      // Keep the receipt so the user can supply the reference manually.
      scanMessage = error instanceof Error ? error.message : 'Automatic reference extraction was unsuccessful.';
    }
    const receiptId = randomUUID();
    await getDb().insert(billingReceipts).values({
      id: receiptId, organisationId, uploadedByAdminId: actor.id, reference: reference ?? '',
      contentType: file.type, contentBase64: bytes.toString('base64'),
    });
    return { ok: true, receiptId, reference, ...(scanMessage ? { scanMessage } : {}) };
  } catch (error) {
    return { ok: false, error: error instanceof AppError ? error.message : 'The receipt could not be saved. Please try again.' };
  }
}
