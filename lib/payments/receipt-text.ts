/**
 * Extract a payment identifier only when OCR text associates it with a recognised
 * receipt/transaction label. Never fall back to arbitrary numbers on a receipt.
 */
export function extractReceiptReference(text: string): string | null {
  // Flatten OCR line breaks and normalise common non-breaking spaces.
  const normalized = text.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
  const label = /\b(?:transaction|txn|trans(?:action)?\.?|payment|pay(?:ment)?|receipt|rcpt|bank\s+transfer|transfer|teller|retrieval|nip\s+session)\s*(?:reference|ref(?:erence)?|number|no|num(?:ber)?|id|code|serial(?:\s+number)?|#)|\b(?:retrieval\s+reference(?:\s+number)?|session\s*id|reference(?:\s+(?:number|no|num(?:ber)?|#))?|rrr|rrn|utr)\b/gi;
  const values = new Set<string>();
  for (const match of normalized.matchAll(label)) {
    const remainder = normalized.slice((match.index ?? 0) + match[0].length);
    const valueMatch = remainder.match(/^\s*[.:#=\-]?\s*([A-Za-z0-9][A-Za-z0-9/_-]{3,99})(?![A-Za-z0-9/_-])/);
    const value = valueMatch?.[1];
    if (value && /\d/.test(value)) values.add(value);
  }
  return values.size === 1 ? [...values][0]! : null;
}
