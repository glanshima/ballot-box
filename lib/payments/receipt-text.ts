/**
 * Extract receipt identifiers and amounts only when tied to recognised labels.
 * Ambiguous values are deliberately left for manual confirmation.
 */
export function extractReceiptReference(text: string): string | null {
  const normalized = text
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  const label = /\b(?:(?:transaction|txn|trans(?:action)?\.?)\s*(?:reference(?:\s*(?:number|no\.?|num(?:ber)?|#))?|ref(?:erence)?\.?|number|no\.?|num(?:ber)?|id|code|serial(?:\s+number)?)|(?:payment|pay(?:ment)?)\s*(?:reference(?:\s*(?:number|no\.?|num(?:ber)?|#))?|ref(?:erence)?\.?|number|no\.?|num(?:ber)?|id|code)|(?:receipt|rcpt|cash\s+receipt)\s*(?:number|no\.?|num(?:ber)?|#|reference|ref\.?|id|code)|(?:bank(?:\s+transfer)?|transfer|teller)\s*(?:reference(?:\s*(?:number|no\.?|num(?:ber)?|#))?|ref(?:erence)?\.?|number|no\.?|num(?:ber)?|id|code)|retrieval\s+reference(?:\s+number)?|nip\s+session\s+id|session\s*(?:id|reference|ref\.?)|reference(?:\s+(?:number|no\.?|num(?:ber)?|#))?|rrr|rrn|utr)(?![A-Za-z0-9])/gi;
  const values = new Set<string>();
  for (const match of normalized.matchAll(label)) {
    const remainder = normalized.slice((match.index ?? 0) + match[0].length);
    const found = remainder.match(/^\s*[.:#=\-]*\s*([A-Za-z0-9][A-Za-z0-9/_-]{3,99})(?![A-Za-z0-9/_-])/)
      ?? remainder.match(/^\s*\n\s*([A-Za-z0-9][A-Za-z0-9/_-]{3,99})(?![A-Za-z0-9/_-])/);
    const value = found?.[1];
    if (value && /\d/.test(value)) values.add(value);
  }
  return values.size === 1 ? [...values][0]! : null;
}

function normalizeReceiptAmount(raw: string): string | null {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole = '', fraction = ''] = raw.replace(/,/g, '').split('.');
  try {
    const integer = BigInt(whole);
    if (integer <= 0n || integer > 2147483647n) return null;
    return integer.toString() + '.' + fraction.padEnd(2, '0');
  } catch {
    return null;
  }
}

export type ReceiptAmountEvidence = {
  amount: string;
  label: string;
  raw: string;
  evidence: string;
};

/** Returns a candidate only when one unique, labelled amount is present. */
export function extractReceiptAmountEvidence(text: string): ReceiptAmountEvidence | null {
  const lines = text.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/\r\n?/g, '\n').split('\n');
  const label = /\b(transaction\s+amount|transfer\s+(?:amount|value)|payment\s+amount|amount\s+(?:paid|received|transferred|debited|credited)|total\s+amount|amount\s*\((?:NGN|N)\)|(?:NGN|N)\s+amount|debit\s+amount|credit\s+amount|beneficiary\s+amount|amount|total)\b/gi;
  const amountPattern = /^\s*[:=–—-]?\s*(?:(?:NGN|NGR|N)\s*|₦\s*|USD\s*|GBP\s*|EUR\s*|GHS\s*|KES\s*|ZAR\s*|CAD\s*|AUD\s*|JPY\s*|CNY\s*|\$\s*|£\s*|€\s*)?((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?)(?:\s*(?:NGN|NGR|USD|GBP|EUR|GHS|KES|ZAR|CAD|AUD|JPY|CNY))?(?![A-Za-z0-9,]|\.\d)/i;
  const excludedPrefix = /(?:^|[\s:])(?:fee|charge|vat|tax|balance|available|limit|minimum|maximum|previous|opening|closing)\s*$/i;
  const excludedValue = /^\s*(?:fee|charge|vat|tax|balance|available|limit|minimum|maximum|previous|opening|closing)\b/i;
  const candidates = new Map<string, ReceiptAmountEvidence>();
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    for (const match of line.matchAll(label)) {
      const at = match.index ?? 0;
      if (excludedPrefix.test(line.slice(0, at))) continue;
      let remainder = line.slice(at + match[0].length);
      let evidence = line.trim();
      if (!/\d/.test(remainder) && lines[index + 1]) {
        remainder = lines[index + 1]!;
        evidence = (line.trim() + ' ' + remainder.trim()).trim();
      }
      if (excludedValue.test(remainder)) continue;
      const found = remainder.match(amountPattern);
      const amount = found?.[1] ? normalizeReceiptAmount(found[1]) : null;
      if (amount) candidates.set(amount, { amount, label: match[0].trim(), raw: found![0].trim(), evidence });
    }
  }
  return candidates.size === 1 ? [...candidates.values()][0]! : null;
}

export function extractReceiptAmount(text: string): string | null {
  return extractReceiptAmountEvidence(text)?.amount ?? null;
}
