import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { billingPlans, billingSettings, platformSettings } from '@/lib/db/schema';
import { electionEntitlementPrice } from './pricing';

export async function getBillingSettings() {
  const [row] = await getDb().select().from(billingSettings).where(eq(billingSettings.id, 'platform')).limit(1);
  if (row) return row;
  const price = electionEntitlementPrice();
  return price ? { ...price, bankInstructions: null, cashInstructions: null } : null;
}

export async function getActiveBillingPlans() {
  return getDb().select().from(billingPlans).where(eq(billingPlans.status, 'active'))
    .orderBy(asc(billingPlans.sortOrder), asc(billingPlans.name));
}

export async function getManualApprovalThresholdMinor(): Promise<number> {
  const [row] = await getDb().select({ value: platformSettings.value })
    .from(platformSettings).where(eq(platformSettings.key, 'billing_manual_approval_threshold_minor')).limit(1);
  const value = row?.value;
  const threshold = typeof value === 'number' ? value : Number((value as { amountMinor?: unknown } | null)?.amountMinor);
  // Fail-safe default: every manual payment requires two distinct reviewers until configured.
  return Number.isSafeInteger(threshold) && threshold >= 0 ? threshold : 0;
}
