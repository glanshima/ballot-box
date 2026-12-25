/** Price is deliberately deployment-configured; checkout is unavailable until both values are set. */
export function electionEntitlementPrice(): { amountMinor: number; currency: string } | null {
  const rawAmount = process.env.ELECTION_ENTITLEMENT_AMOUNT_MINOR?.trim();
  const rawCurrency = process.env.ELECTION_ENTITLEMENT_CURRENCY?.trim().toUpperCase();
  if (!rawAmount || !rawCurrency) return null;
  const amountMinor = Number(rawAmount);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > 2_147_483_647) return null;
  if (!/^[A-Z]{3}$/.test(rawCurrency)) return null;
  return { amountMinor, currency: rawCurrency };
}

export function formatMoney(amountMinor: number, currency: string): string {
  const locale = currency.toUpperCase() === 'NGN' ? 'en-NG' : 'en';
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase(), currencyDisplay: 'symbol' });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(amountMinor / (10 ** digits));
}

/** Parse a user-confirmed major-unit amount into integer currency minor units. */
export function parseMoneyToMinor(input: string, currency: string): number | null {
  const code = currency.toUpperCase();
  try {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
    const value = input.trim().replace(/^[A-Z]{3}\s*/i, '').replace(/[₦$£€]/g, '').replace(/\s+/g, '');
    if (!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?$/.test(value)) return null;
    const [whole, fraction = ''] = value.replace(/,/g, '').split('.');
    if (fraction.length > digits) return null;
    const minor = Number(whole) * (10 ** digits) + Number((fraction + '0'.repeat(digits)).slice(0, digits) || '0');
    return Number.isSafeInteger(minor) && minor > 0 && minor <= 2_147_483_647 ? minor : null;
  } catch { return null; }
}

/** Parse a receipt amount in major currency units without losing its currency marker. */
export function parseReceiptAmountToMinorUnits(input: string, currency: string): number | null {
  const code = currency.trim().toUpperCase();
  const trimmed = input.trim();
  try {
    const hasNairaMarker = /^(?:₦|NGN|N)\\s*/i.test(trimmed) || /\\s*NGN$/i.test(trimmed);
    if (hasNairaMarker && code !== 'NGN') return null;
    const normalized = code === 'NGN'
      ? trimmed.replace(/^(?:₦|NGN|N)\\s*/i, '').replace(/\\s*NGN$/i, '')
      : trimmed;
    if (!/^(?:0|[1-9]\\d*|[1-9]\\d{0,2}(?:,\\d{3})+)(?:\\.\\d+)?$/.test(normalized)) return null;
    const fractionDigits = new Intl.NumberFormat('en', { style: 'currency', currency: code })
      .resolvedOptions().maximumFractionDigits ?? 2;
    const [wholePart, fraction = ''] = normalized.split('.');
    const whole = wholePart ?? '';
    if (!whole || fraction.length > fractionDigits) return null;
    const scale = 10n ** BigInt(fractionDigits);
    const minor = BigInt(whole.replace(/,/g, '')) * scale
      + BigInt((fraction + '0'.repeat(fractionDigits)).slice(0, fractionDigits) || '0');
    if (minor < 1n || minor > 2147483647n) return null;
    return Number(minor);
  } catch {
    return null;
  }
}
