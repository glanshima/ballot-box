import { extractReceiptReference } from './receipt-text';

export const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;
export const RECEIPT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export async function readBillingReceipt(bytes: Buffer): Promise<string> {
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
  const body = await response.json().catch(() => null) as { responses?: { fullTextAnnotation?: { text?: string }; error?: unknown }[] } | null;
  const result = body?.responses?.[0];
  if (!response.ok || !result || result.error) throw new Error('Receipt scanning is temporarily unavailable. Please try again.');
  const reference = extractReceiptReference(result.fullTextAnnotation?.text ?? '');
  if (!reference) throw new Error('A unique labelled receipt or transaction reference could not be read. Upload a clearer image.');
  return reference;
}
