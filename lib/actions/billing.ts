'use server';

import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, lte, or, isNull } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireOrganisationAction } from '@/lib/authz';
import { appUrl } from '@/lib/env';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, electionOrders, organisations, paymentTransactions } from '@/lib/db/schema';
import { initializePaystackCheckout } from '@/lib/payments/paystack';
import { electionEntitlementPrice } from '@/lib/payments/pricing';

export async function startElectionEntitlementCheckout(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const organisationId = getStr(fd, 'organisationId') ?? '';
    const actor = await requireOrganisationAction(organisationId, 'organisation.payments.manage');
    const email = (getStr(fd, 'email') ?? actor.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new AppError('Enter a valid billing email.');
    const price = electionEntitlementPrice();
    if (!price) throw new AppError('Online checkout is not configured yet. Please contact BallotBox support.');
    const db = getDb();
    const [organisation] = await db.select({ id: organisations.id, name: organisations.name, status: organisations.status })
      .from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    if (!organisation || organisation.status !== 'active') throw new AppError('This organisation is not active.');

    const orderId = randomUUID();
    const reference = `bbx-${randomUUID().replaceAll('-', '')}`;
    await db.insert(electionOrders).values({
      id: orderId, organisationId, amountMinor: price.amountMinor, currency: price.currency,
      paymentMethod: 'paystack', status: 'pending', createdByAdminId: actor.id,
    });
    await db.insert(paymentTransactions).values({
      orderId, provider: 'paystack', providerReference: reference, amountMinor: price.amountMinor,
      currency: price.currency, status: 'awaiting_payment', submittedByAdminId: actor.id,
    });

    let checkout;
    try {
      checkout = await initializePaystackCheckout({
        email, amountMinor: price.amountMinor, currency: price.currency, reference,
        callbackUrl: `${appUrl()}/admin/billing/return`,
        metadata: { orderId, organisationId, product: 'election_entitlement' },
      });
    } catch (error) {
      await db.update(paymentTransactions).set({ status: 'rejected', updatedAt: new Date(), verificationMetadata: { initializationError: error instanceof Error ? error.message.slice(0, 200) : 'unknown' } }).where(eq(paymentTransactions.providerReference, reference));
      await db.update(electionOrders).set({ status: 'failed', updatedAt: new Date() }).where(eq(electionOrders.id, orderId));
      throw new AppError(error instanceof Error ? error.message : 'Could not start Paystack checkout.');
    }
    await logAudit({ actor: actor.email, actorId: actor.id, action: 'billing.checkout.initialize', organisationId, targetType: 'election_order', targetId: orderId, meta: { provider: 'paystack', currency: price.currency, amountMinor: price.amountMinor } });
    revalidatePath('/admin/billing');
    return { message: 'Checkout is ready. Continue to Paystack to complete payment.', link: checkout.authorizationUrl };
  });
}

export async function billingOrganisationsForUser(adminId: string, role: string) {
  const db = getDb();
  const now = new Date();
  if (role === 'super_admin') return db.select({ id: organisations.id, name: organisations.name })
    .from(organisations).where(eq(organisations.status, 'active')).orderBy(asc(organisations.name));
  return db.select({ id: organisations.id, name: organisations.name })
    .from(organisations).innerJoin(adminOrganisationAssignments, eq(adminOrganisationAssignments.organisationId, organisations.id))
    .where(and(
      eq(adminOrganisationAssignments.adminId, adminId), eq(adminOrganisationAssignments.status, 'active'),
      eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now),
      or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)),
    )).orderBy(asc(organisations.name));
}
