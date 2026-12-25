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
