/**
 * Extract receipt identifiers and amounts while keeping ambiguous values for
 * manual confirmation. Prefer transaction-specific identifiers over session IDs.
 */
type ReferenceCandidate = { value: string; priority: number };

export function extractReceiptReference(text: string): string | null {
  const normalized = text
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  const label = /\b(?:(?:transaction|txn|trans(?:action)?\.?)\s*(?:reference(?:\s*(?:number|no\.?|num(?:ber)?|#))?|ref(?:erence)?\.?|number|no\.?|num(?:ber)?|id|code|serial(?:\s+number)?)|(?:payment|pay(?:ment)?)\s*(?:reference(?:\s*(?:number|no\.?|num(?:ber)?|#))?|ref(?:erence)?\.?|number|no\.?|num(?:ber)?|id|code)|(?:receipt|rcpt|cash\s+receipt)\s*(?:number|no\.?|num(?:ber)?|#|reference|ref\.?|id|code)|(?:bank(?:\s+transfer)?|transfer|teller)\s*(?:reference(?:\s*(?:number|no\.?|num(?:ber)?|#))?|ref(?:erence)?\.?|number|no\.?|num(?:ber)?|id|code)|retrieval\s+reference(?:\s+number)?|nip\s+session\s+id|session\s*(?:id|reference|ref\.?)|reference(?:\s+(?:number|no\.?|num(?:ber)?|#))?|rrr|rrn|utr)(?![A-Za-z0-9])/gi;
  const candidates: ReferenceCandidate[] = [];
  for (const match of normalized.matchAll(label)) {
    const remainder = normalized.slice((match.index ?? 0) + match[0].length);
    const found = remainder.match(/^\s*[.:#=\-]*\s*([A-Za-z0-9][A-Za-z0-9/_-]{3,99})(?![A-Za-z0-9/_-])/)
      ?? remainder.match(/^\s*\n\s*([A-Za-z0-9][A-Za-z0-9/_-]{3,99})(?![A-Za-z0-9/_-])/);
    const value = found?.[1];
    if (!value || !/\d/.test(value)) continue;

    const labelText = match[0].toLowerCase();
    const priority = /^(?:transaction|txn|trans)/.test(labelText) ? 0
      : /^(?:payment|pay)/.test(labelText) ? 1
      : /^(?:receipt|rcpt|cash\s+receipt)/.test(labelText) ? 2
      : /^(?:bank|transfer|teller|retrieval)/.test(labelText) ? 3
      : /^(?:session|nip\s+session)/.test(labelText) ? 5
      : 4;
    candidates.push({ value, priority });
  }

  // OPay can return the transaction number far away from its label in
  // Vision's column-reading order. For OPay bank transfers, prefer the
  // unique 18–26 digit transaction number; the longer Session ID is not a
  // transaction reference. Keep the explicit label check for POS receipts.
  const isOpay = /\\bopay\\b/i.test(normalized);
  const isOpayTransfer = isOpay && /\\btransfer\\s+to\\s+bank\\b/i.test(normalized);
  if ((isOpay && /\\btransaction\\s+no\\s*\\.?/i.test(normalized)) || isOpayTransfer) {
    const sessionValues = new Set(candidates.filter(candidate => candidate.priority === 5).map(candidate => candidate.value));
    const transactionNumbers = new Set([...normalized.matchAll(/\\b\\d{18,26}\\b/g)]
      .map(match => match[0]).filter(value => !sessionValues.has(value)));
    if (transactionNumbers.size === 1) candidates.push({ value: [...transactionNumbers][0]!, priority: 0 });
  }

  if (!candidates.length) return null;
  const bestPriority = Math.min(...candidates.map(candidate => candidate.priority));
  const bestValues = new Set(candidates.filter(candidate => candidate.priority === bestPriority).map(candidate => candidate.value));
  return bestValues.size === 1 ? [...bestValues][0]! : null;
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
  const label = /\b(card\s+payment|transaction\s+amount|transfer\s+(?:amount|value)|payment\s+amount|amount\s+(?:paid|received|transferred|debited|credited)|total\s+(?:amount|paid)|amount\s*\((?:NGN|N)\)|(?:NGN|N)\s+amount|amount|total)\b/gi;
  const amountPattern = /^\s*[:=#–—-]?\s*(?:(?:NGN|NGR|N)\s*|₦\s*|USD\s*|GBP\s*|EUR\s*|GHS\s*|KES\s*|ZAR\s*|CAD\s*|AUD\s*|JPY\s*|CNY\s*|\$\s*|£\s*|€\s*)?((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?)(?:\s*(?:NGN|NGR|USD|GBP|EUR|GHS|KES|ZAR|CAD|AUD|JPY|CNY))?(?![A-Za-z0-9,]|\.\d)/i;
  const excludedPrefix = /(?:^|[\s:])(?:fee|charge|vat|tax|balance|available|limit|minimum|maximum|previous|opening|closing|debit|credit|beneficiary)\s*$/i;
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
  if (candidates.size === 1) return [...candidates.values()][0]!;

  // OPay transfer receipts place the prominent amount directly under
  // "TRANSFER TO BANK". Vision may merge the heading, currency and status
  // onto one line, or misread the Naira glyph as '#'. Use this layout only
  // when the OPay transfer heading is present and one amount is unambiguous.
  if (/\bopay\b/i.test(lines.join(' ')) && /\btransfer\s+to\s+bank\b/i.test(lines.join(' '))) {
    const transferIndex = lines.findIndex(line => /\btransfer\s+to\s+bank\b/i.test(line));
    const context = lines.slice(transferIndex, transferIndex + 3).join(' ');
    const match = context.match(/(?:₦|NGN|NGR|\bN\b|#)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?![\d,])/i);
    const amount = match?.[1] ? normalizeReceiptAmount(match[1]) : null;
    if (amount) return {
      amount,
      label: 'TRANSFER TO BANK',
      raw: match![0].trim(),
      evidence: context.trim(),
    };
  }

  // Many bank and wallet receipts show the amount as a large, standalone
  // currency figure (for example, beneath "TRANSFER TO BANK") with no label.
  // Only accept a currency-marked standalone line and only when it is unique.
  const standalone = new Map<string, ReceiptAmountEvidence>();
  const currencyLine = /^\s*(₦|NGN|NGR|N)\s*((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?)\s*$/i;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const match = line.match(currencyLine);
    if (!match) continue;
    const context = [lines[index - 1] ?? '', line, lines[index + 1] ?? ''].join(' ');
    if (/\b(?:fee|charge|vat|tax|balance|available|limit|minimum|maximum)\b/i.test(context)) continue;
    const amount = normalizeReceiptAmount(match[2]!);
    if (amount) standalone.set(amount, {
      amount,
      label: 'Standalone currency amount',
      raw: line.trim(),
      evidence: line.trim(),
    });
  }
  return standalone.size === 1 ? [...standalone.values()][0]! : null;
}

export function extractReceiptAmount(text: string): string | null {
  return extractReceiptAmountEvidence(text)?.amount ?? null;
}
