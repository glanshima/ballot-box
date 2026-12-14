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
