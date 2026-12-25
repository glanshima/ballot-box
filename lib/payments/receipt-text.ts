/**
 * Extract a payment identifier only when OCR text associates it with a recognised
 * receipt/transaction label. Never fall back to arbitrary numbers on a receipt.
 */
export function extractReceiptReference(text: string): string | null {
  // Flatten OCR line breaks and normalise common non-breaking spaces.
  const normalized = text.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
  // Keep compound labels (for example, "Transaction Reference Number") together.
  const label = /\b(?:(?:transaction|txn|trans(?:action)?\.?)\s*(?:reference(?:\s*(?:number|no\.?|num(?:ber)?|#))?|ref(?:erence)?\.?|number|no\.?|num(?:ber)?|id|code|serial(?:\s+number)?)|(?:payment|pay(?:ment)?)\s*(?:reference(?:\s*(?:number|no\.?|num(?:ber)?|#))?|ref(?:erence)?\.?|number|no\.?|num(?:ber)?|id|code)|(?:receipt|rcpt|cash\s+receipt)\s*(?:number|no\.?|num(?:ber)?|#|reference|ref\.?|id|code)|(?:bank\s+transfer|transfer|teller)\s*(?:reference(?:\s*(?:number|no\.?|num(?:ber)?|#))?|ref(?:erence)?\.?|number|no\.?|num(?:ber)?|id|code)|retrieval\s+reference(?:\s+number)?|nip\s+session\s+id|session\s*id|reference(?:\s+(?:number|no\.?|num(?:ber)?|#))?|rrr|rrn|utr)(?![A-Za-z0-9])/gi;
  const values = new Set<string>();
  for (const match of normalized.matchAll(label)) {
    const remainder = normalized.slice((match.index ?? 0) + match[0].length);
    // OCR commonly leaves punctuation after abbreviated labels ("No. :").
    const valueMatch = remainder.match(/^\s*[.:#=\-]*\s*([A-Za-z0-9][A-Za-z0-9/_-]{3,99})(?![A-Za-z0-9/_-])/);
    const value = valueMatch?.[1];
    if (value && /\d/.test(value)) values.add(value);
  }
  return values.size === 1 ? [...values][0]! : null;
}


/**
 * Extract a payment amount only when it follows a recognised amount label.
 * Returns a plain decimal string (without grouping separators or currency symbols).
 * Multiple different labelled amounts are treated as ambiguous.
 */
export function extractReceiptAmount(text: string): string | null {
  const lines = text.replace(/[\\u00a0\\u2007\\u202f]/g, ' ').replace(/\\r/g, '').split('\\n');
  const label = /\\b(?:transaction\\s+amount|transfer\\s+amount|debit\\s+amount|credit\\s+amount|total\\s+amount|amount\\s+(?:paid|received|transferred|debited|credited)|amount|total)\\b/gi;
  const values = new Set<string>();
  const amountPattern = /^\\s*[:=–—-]?\\s*(?:NGN|NGR|USD|GBP|EUR|GHS|KES|ZAR|CAD|AUD|JPY|CNY|₦|\\$|£|€)?\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)\\s*(?:NGN|NGR|USD|GBP|EUR|GHS|KES|ZAR|CAD|AUD|JPY|CNY)?\\b?/i;

  for (let index = 0; index < lines.length; index += 1) {
    for (const match of lines[index]!.matchAll(label)) {
      let remainder = lines[index]!.slice((match.index ?? 0) + match[0].length);
      if (!/[0-9]/.test(remainder) && lines[index + 1]) remainder = lines[index + 1]!;
      const valueMatch = remainder.match(amountPattern);
      const raw = valueMatch?.[1];
      if (!raw || !/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\\.[0-9]{1,2})?$/.test(raw)) continue;
      const normalized = raw.replace(/,/g, '');
      if (Number.isFinite(Number(normalized)) && Number(normalized) > 0) values.add(normalized);
    }
  }
  return values.size === 1 ? [...values][0]! : null;
}
