/**
 * Extract a payment identifier only when OCR text associates it with a recognised
 * receipt/transaction label. Never fall back to arbitrary long numbers on a receipt.
 */
export function extractReceiptReference(text: string): string | null {
  // OCR engines may split a label and its value across lines or use unusual spacing.
  const normalized = text.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
  const label = /(?:\b(?:transaction|txn|trans(?:action)?\\.?|payment|pay(?:ment)?|receipt|rcpt|bank\s+transfer|transfer|teller|retrieval|nip\s+session)\s*(?:reference|ref(?:erence)?|number|no\.?|num(?:ber)?|id|code|serial(?:\s+number)?|#)|\b(?:retrieval\s+reference(?:\s+number)?|session\s*id|reference(?:\s*(?:number|no\.?|#))?|rrr|rrn|utr)\b)\s*[:#=\-]?\s*([A-Za-z0-9][A-Za-z0-9/_-]{3,99})(?![A-Za-z0-9/_-])/gi;
  const matches = [...normalized.matchAll(label)];
  const values = [...new Set(matches.map(match => match[1]!).filter(value => /\d/.test(value)))];
  return values.length === 1 ? values[0]! : null;
}
