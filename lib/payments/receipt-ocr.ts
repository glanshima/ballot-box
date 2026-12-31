import { extractReceiptAmountEvidence, extractReceiptReference } from './receipt-text';

export const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;
export const RECEIPT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type BillingReceiptOcrResult = {
  text: string;
  reference: string | null;
  amount: string | null;
  amountLabel: string | null;
  amountRaw: string | null;
  amountEvidence: string | null;
};

export async function readBillingReceipt(bytes: Buffer): Promise<BillingReceiptOcrResult> {
  const key = process.env.GOOGLE_CLOUD_VISION_API_KEY;
  if (!key) throw new Error('Receipt scanning is not configured. Contact BallotBox support.');
  let response: Response;
  try {
    response = await fetch('https://vision.googleapis.com/v1/images:annotate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
      body: JSON.stringify({ requests: [{ image: { content: bytes.toString('base64') }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }] }] }),
      signal: AbortSignal.timeout(20000),
      cache: 'no-store',
    });
  } catch {
    throw new Error('Receipt scanning is temporarily unavailable. Please try again.');
  }
  const body = await response.json().catch(() => null) as {
    responses?: { fullTextAnnotation?: { text?: string }; error?: unknown }[];
  } | null;
  const result = body?.responses?.[0];
  if (!response.ok || !result || result.error) throw new Error('Receipt scanning is temporarily unavailable. Please try again.');
  const text = result.fullTextAnnotation?.text ?? '';
  const amount = extractReceiptAmountEvidence(text);
  return {
    text: text.slice(0, 20000),
    reference: extractReceiptReference(text),
    amount: amount?.amount ?? null,
    amountLabel: amount?.label ?? null,
    amountRaw: amount?.raw ?? null,
    amountEvidence: amount?.evidence ?? null,
  };
}
