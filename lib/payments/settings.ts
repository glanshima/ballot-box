import { eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { billingSettings } from '@/lib/db/schema';
import { electionEntitlementPrice } from './pricing';

export async function getBillingSettings() {
  const [row] = await getDb().select().from(billingSettings).where(eq(billingSettings.id, 'platform')).limit(1);
  if (row) return row;
  const price = electionEntitlementPrice();
  return price ? { ...price, bankInstructions: null, cashInstructions: null } : null;
}
