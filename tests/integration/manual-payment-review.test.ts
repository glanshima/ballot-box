/**
 * Database-backed regression tests for staged manual payment review and
 * custom platform role boundaries. Runs only against TEST_DATABASE_URL.
 */
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/auth', () => ({ auth: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

let db: ReturnType<typeof import('@/lib/db/client').getDb>;
let s: typeof import('@/lib/db/schema');
let authMock: ReturnType<typeof vi.fn>;
let billing: typeof import('@/lib/actions/billing-operations');
let adminActions: typeof import('@/lib/actions/admins');
let authz: typeof import('@/lib/authz');
const createdAdminIds: string[] = [];

async function makeAdmin(role: 'super_admin' | 'system_admin' | 'platform_staff', label: string) {
  const [row] = await db.insert(s.admins).values({
    name: label,
    email: `it-${label.toLowerCase().replace(/[^a-z]+/g, '-')}-${crypto.randomUUID()}@test.invalid`,
    passwordHash: 'integration-test-not-a-password',
    role,
    accountStatus: 'active',
    isActive: true,
  }).returning();
  createdAdminIds.push(row!.id);
  return row!;
}

function asUser(user: { id: string; email: string; name: string | null; role: string; sessionVersion: number }) {
  authMock.mockResolvedValue({ user: {
    id: user.id, email: user.email, name: user.name, role: user.role, sessionVersion: user.sessionVersion,
  } });
}

async function makeManualPayment(submitterId: string, amountMinor = 2_000_000) {
  const [organisation] = await db.insert(s.organisations).values({
    name: 'Integration payment organisation',
    slug: `it-payment-${crypto.randomUUID()}`,
    status: 'active',
  }).returning();
  const [order] = await db.insert(s.electionOrders).values({
    organisationId: organisation!.id,
    amountMinor,
    currency: 'NGN',
    paymentMethod: 'bank_transfer',
    status: 'pending',
    createdByAdminId: submitterId,
  }).returning();
  const [payment] = await db.insert(s.paymentTransactions).values({
    orderId: order!.id,
    provider: 'bank_transfer',
    providerReference: `IT-${crypto.randomUUID()}`,
    amountMinor,
    currency: 'NGN',
    status: 'awaiting_verification',
    submittedByAdminId: submitterId,
  }).returning();
  const [receipt] = await db.insert(s.billingReceipts).values({
    organisationId: organisation!.id,
    uploadedByAdminId: submitterId,
    orderId: order!.id,
    reference: payment!.providerReference,
    contentType: 'image/png',
    contentBase64: 'aW50ZWdyYXRpb24tdGVzdC1ldmlkZW5jZQ==',
    extractionStatus: 'manual',
  }).returning();
  return { organisation: organisation!, order: order!, payment: payment!, receipt: receipt! };
}

async function financeRoleFor(adminId: string) {
  const [role] = await db.select().from(s.platformRoles).where(eq(s.platformRoles.roleKey, 'finance')).limit(1);
  if (!role) throw new Error('The migration-seeded Finance role is missing.');
  await db.insert(s.platformAdminRoleAssignments).values({ adminId, roleId: role.id });
}

d('manual payment staged review (integration)', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = url!;
    db = (await import('@/lib/db/client')).getDb();
    s = await import('@/lib/db/schema');
    authMock = (await import('@/auth')).auth as unknown as ReturnType<typeof vi.fn>;
    billing = await import('@/lib/actions/billing-operations');
    adminActions = await import('@/lib/actions/admins');
    authz = await import('@/lib/authz');
  });

  afterAll(async () => {
    if (createdAdminIds.length) {
      await db.update(s.admins)
        .set({ isActive: false, accountStatus: 'deactivated' })
        .where(inArray(s.admins.id, createdAdminIds));
    }
  });

  it('Finance recommends and only the Administrator final approval issues one entitlement', async () => {
    const submitter = await makeAdmin('system_admin', 'Submitter');
    const finance = await makeAdmin('platform_staff', 'Finance Reviewer');
    const administrator = await makeAdmin('super_admin', 'Administrator');
    await financeRoleFor(finance.id);
    const fixture = await makeManualPayment(submitter.id);

    asUser(finance);
    const recommendationFd = new FormData();
    recommendationFd.set('orderId', fixture.order.id);
    recommendationFd.set('recommendation', 'verified');
    recommendationFd.set('verifiedAmount', '20,000.00');
    recommendationFd.set('reason', 'Bank credit independently confirmed.');
    const recommendation = await billing.recommendManualPayment(null, recommendationFd);
    expect(recommendation).toMatchObject({ ok: true });

    const beforeDecision = await db.select().from(s.electionEntitlements).where(eq(s.electionEntitlements.orderId, fixture.order.id));
    expect(beforeDecision).toHaveLength(0);

    asUser(administrator);
    const decisionFd = new FormData();
    decisionFd.set('orderId', fixture.order.id);
    decisionFd.set('decision', 'approve');
    decisionFd.set('verifiedAmount', '20,000.00');
    decisionFd.set('reason', 'Matched the receiving bank credit.');
    const decision = await billing.decideManualPayment(null, decisionFd);
    expect(decision).toMatchObject({ ok: true });

    const [updatedOrder] = await db.select().from(s.electionOrders).where(eq(s.electionOrders.id, fixture.order.id));
    const [updatedPayment] = await db.select().from(s.paymentTransactions).where(eq(s.paymentTransactions.id, fixture.payment.id));
    const entitlements = await db.select().from(s.electionEntitlements).where(eq(s.electionEntitlements.orderId, fixture.order.id));
    expect(updatedOrder?.status).toBe('paid');
    expect(updatedPayment?.status).toBe('confirmed');
    expect(entitlements).toHaveLength(1);
    expect(entitlements[0]?.status).toBe('available');
  });

  it('does not allow the Administrator to decide before Finance has recommended', async () => {
    const submitter = await makeAdmin('system_admin', 'No Recommendation Submitter');
    const administrator = await makeAdmin('super_admin', 'No Recommendation Administrator');
    const fixture = await makeManualPayment(submitter.id);
    asUser(administrator);
    const fd = new FormData();
    fd.set('orderId', fixture.order.id);
    fd.set('decision', 'approve');
    fd.set('verifiedAmount', '20,000.00');
    fd.set('reason', 'No Finance recommendation exists.');
    expect(await billing.decideManualPayment(null, fd)).toMatchObject({ ok: false, code: 'BILL_FINANCE_RECOMMENDATION_REQUIRED' });
    expect(await db.select().from(s.electionEntitlements).where(eq(s.electionEntitlements.orderId, fixture.order.id))).toHaveLength(0);
  });

  it('records Administrator rejection after Finance recommendation without issuing an entitlement', async () => {
    const submitter = await makeAdmin('system_admin', 'Reject Submitter');
    const finance = await makeAdmin('platform_staff', 'Reject Finance');
    const administrator = await makeAdmin('super_admin', 'Reject Administrator');
    await financeRoleFor(finance.id);
    const fixture = await makeManualPayment(submitter.id);
    asUser(finance);
    const recommendationFd = new FormData();
    recommendationFd.set('orderId', fixture.order.id);
    recommendationFd.set('recommendation', 'rejected');
    recommendationFd.set('reason', 'Receiving bank could not confirm credit.');
    expect(await billing.recommendManualPayment(null, recommendationFd)).toMatchObject({ ok: true });
    asUser(administrator);
    const decisionFd = new FormData();
    decisionFd.set('orderId', fixture.order.id);
    decisionFd.set('decision', 'reject');
    decisionFd.set('reason', 'Final rejection after Finance review.');
    expect(await billing.decideManualPayment(null, decisionFd)).toMatchObject({ ok: true });
    const [order] = await db.select().from(s.electionOrders).where(eq(s.electionOrders.id, fixture.order.id));
    const [payment] = await db.select().from(s.paymentTransactions).where(eq(s.paymentTransactions.id, fixture.payment.id));
    expect(order?.status).toBe('failed');
    expect(payment?.status).toBe('rejected');
    expect(await db.select().from(s.electionEntitlements).where(eq(s.electionEntitlements.orderId, fixture.order.id))).toHaveLength(0);
  });

  it('requires replacement evidence after a request for more information and reviews the new evidence in a new round', async () => {
    const submitter = await makeAdmin('system_admin', 'Evidence Submitter');
    const finance = await makeAdmin('platform_staff', 'Evidence Finance');
    await financeRoleFor(finance.id);
    const fixture = await makeManualPayment(submitter.id);

    asUser(finance);
    const requestFd = new FormData();
    requestFd.set('orderId', fixture.order.id);
    requestFd.set('recommendation', 'more_information');
    requestFd.set('reason', 'Please provide a clearer receipt and confirm the transfer reference.');
    expect(await billing.recommendManualPayment(null, requestFd)).toMatchObject({ ok: true });

    const firstRound = await db.select().from(s.billingManualPaymentRecommendations)
      .where(eq(s.billingManualPaymentRecommendations.paymentId, fixture.payment.id));
    expect(firstRound).toHaveLength(1);
    expect(firstRound[0]?.reviewRound).toBe(1);
    expect(firstRound[0]?.recommendation).toBe('more_information');

    await db.insert(s.adminOrganisationAssignments).values({
      adminId: submitter.id,
      organisationId: fixture.organisation.id,
      role: 'system_admin',
      status: 'active',
      assignedBy: submitter.id,
    });
    asUser(submitter);
    const replacementReference = `IT-REPLACEMENT-${crypto.randomUUID()}`;
    const [replacementReceipt] = await db.insert(s.billingReceipts).values({
      organisationId: fixture.organisation.id,
      uploadedByAdminId: submitter.id,
      reference: replacementReference,
      contentType: 'image/png',
      contentBase64: 'cmVwbGFjZW1lbnQtZXZpZGVuY2U=',
      extractionStatus: 'manual',
    }).returning();
    const resubmitFd = new FormData();
    resubmitFd.set('organisationId', fixture.organisation.id);
    resubmitFd.set('orderId', fixture.order.id);
    resubmitFd.set('receiptId', replacementReceipt!.id);
    resubmitFd.set('reference', replacementReference);
    resubmitFd.set('amount', '20,000.00');
    expect(await billing.resubmitManualPaymentEvidence(null, resubmitFd)).toMatchObject({ ok: true });

    const [updatedPayment] = await db.select().from(s.paymentTransactions)
      .where(eq(s.paymentTransactions.id, fixture.payment.id));
    expect(updatedPayment?.providerReference).toBe(replacementReference);
    expect(updatedPayment?.amountMinor).toBe(2_000_000);
    const [linkedReceipt] = await db.select().from(s.billingReceipts)
      .where(eq(s.billingReceipts.id, replacementReceipt!.id));
    expect(linkedReceipt?.orderId).toBe(fixture.order.id);

    asUser(finance);
    const secondRoundFd = new FormData();
    secondRoundFd.set('orderId', fixture.order.id);
    secondRoundFd.set('recommendation', 'verified');
    secondRoundFd.set('verifiedAmount', '20,000.00');
    secondRoundFd.set('reason', 'Replacement receipt and bank credit independently confirmed.');
    expect(await billing.recommendManualPayment(null, secondRoundFd)).toMatchObject({ ok: true });

    const rounds = await db.select().from(s.billingManualPaymentRecommendations)
      .where(eq(s.billingManualPaymentRecommendations.paymentId, fixture.payment.id));
    expect(rounds).toHaveLength(2);
    expect(rounds.map((round) => round.reviewRound)).toEqual([1, 2]);
    expect(rounds[1]?.recommendation).toBe('verified');
    expect(rounds[1]?.evidenceReceiptId).toBe(replacementReceipt!.id);
  });

  it('rejects mismatched independently verified amounts without issuing an entitlement', async () => {
    const submitter = await makeAdmin('system_admin', 'Mismatch Submitter');
    const finance = await makeAdmin('platform_staff', 'Mismatch Finance');
    const administrator = await makeAdmin('super_admin', 'Mismatch Administrator');
    await financeRoleFor(finance.id);
    const fixture = await makeManualPayment(submitter.id);

    asUser(finance);
    const recommendationFd = new FormData();
    recommendationFd.set('orderId', fixture.order.id);
    recommendationFd.set('recommendation', 'verified');
    recommendationFd.set('verifiedAmount', '20,000.00');
    recommendationFd.set('reason', 'Verified the bank credit.');
    expect(await billing.recommendManualPayment(null, recommendationFd)).toMatchObject({ ok: true });

    asUser(administrator);
    const decisionFd = new FormData();
    decisionFd.set('orderId', fixture.order.id);
    decisionFd.set('decision', 'approve');
    decisionFd.set('verifiedAmount', '19,999.00');
    decisionFd.set('reason', 'Checking a mismatched amount.');
    expect(await billing.decideManualPayment(null, decisionFd)).toMatchObject({ ok: false, code: 'BILL_AMOUNT_MISMATCH' });
    expect(await db.select().from(s.electionEntitlements).where(eq(s.electionEntitlements.orderId, fixture.order.id))).toHaveLength(0);
    expect(await db.select().from(s.billingManualPaymentFinalDecisions).where(eq(s.billingManualPaymentFinalDecisions.paymentId, fixture.payment.id))).toHaveLength(0);
  });

  it('prevents Finance staff from making the Administrator final decision', async () => {
    const submitter = await makeAdmin('system_admin', 'Boundary Submitter');
    const finance = await makeAdmin('platform_staff', 'Boundary Finance');
    await financeRoleFor(finance.id);
    const fixture = await makeManualPayment(submitter.id);

    asUser(finance);
    const fd = new FormData();
    fd.set('orderId', fixture.order.id);
    fd.set('decision', 'reject');
    fd.set('reason', 'Finance cannot decide.');
    const result = await billing.decideManualPayment(null, fd);
    expect(result).toMatchObject({ ok: false });
    expect(result?.error).toContain('permission');
    expect(await db.select().from(s.billingManualPaymentFinalDecisions).where(eq(s.billingManualPaymentFinalDecisions.paymentId, fixture.payment.id))).toHaveLength(0);
  });

  it('serialises concurrent final decisions to one immutable decision and one entitlement', async () => {
    const submitter = await makeAdmin('system_admin', 'Concurrent Submitter');
    const finance = await makeAdmin('platform_staff', 'Concurrent Finance');
    const administrator = await makeAdmin('super_admin', 'Concurrent Administrator');
    await financeRoleFor(finance.id);
    const fixture = await makeManualPayment(submitter.id);

    asUser(finance);
    const recommendationFd = new FormData();
    recommendationFd.set('orderId', fixture.order.id);
    recommendationFd.set('recommendation', 'verified');
    recommendationFd.set('verifiedAmount', '20,000.00');
    recommendationFd.set('reason', 'Verified before concurrent decision.');
    expect(await billing.recommendManualPayment(null, recommendationFd)).toMatchObject({ ok: true });

    asUser(administrator);
    const decide = () => {
      const fd = new FormData();
      fd.set('orderId', fixture.order.id);
      fd.set('decision', 'approve');
      fd.set('verifiedAmount', '20,000.00');
      fd.set('reason', 'Concurrent approval race test.');
      return billing.decideManualPayment(null, fd);
    };
    const outcomes = await Promise.all([decide(), decide()]);
    expect(outcomes.filter((outcome) => outcome?.ok)).toHaveLength(1);
    expect(await db.select().from(s.billingManualPaymentFinalDecisions).where(eq(s.billingManualPaymentFinalDecisions.paymentId, fixture.payment.id))).toHaveLength(1);
    expect(await db.select().from(s.electionEntitlements).where(eq(s.electionEntitlements.orderId, fixture.order.id))).toHaveLength(1);
  });

  it('creates and edits custom roles with allowlisted permissions and invalidates assigned sessions', async () => {
    const administrator = await makeAdmin('super_admin', 'RBAC Administrator');
    const staff = await makeAdmin('platform_staff', 'RBAC Staff');
    asUser(administrator);
    const createFd = new FormData();
    const roleKey = `payment_support_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
    createFd.set('name', 'Payment Support');
    createFd.set('roleKey', roleKey);
    createFd.append('permissions', 'platform.billing.view');
    createFd.append('permissions', 'platform.support.manage');
    const created = await adminActions.createPlatformRole(null, createFd);
    expect(created).toMatchObject({ ok: true });

    const [role] = await db.select().from(s.platformRoles).where(eq(s.platformRoles.roleKey, roleKey)).limit(1);
    expect(role?.isSystem).toBe(false);
    await db.insert(s.platformAdminRoleAssignments).values({ adminId: staff.id, roleId: role!.id });
    const initialSessionVersion = staff.sessionVersion;
    asUser(staff);
    expect(await authz.hasPlatformPermission({ id: staff.id, email: staff.email, name: staff.name ?? '', role: 'platform_staff' }, 'platform.support.manage')).toBe(true);
    expect(await authz.hasPlatformPermission({ id: staff.id, email: staff.email, name: staff.name ?? '', role: 'platform_staff' }, 'platform.billing.final_decision')).toBe(false);

    asUser(administrator);
    const updateFd = new FormData();
    updateFd.set('name', 'Payment Evidence Support');
    updateFd.set('permissions', 'platform.billing.view');
    const updated = await adminActions.updatePlatformRole(role!.id, null, updateFd);
    expect(updated).toMatchObject({ ok: true });
    const [updatedStaff] = await db.select().from(s.admins).where(eq(s.admins.id, staff.id)).limit(1);
    expect(updatedStaff!.sessionVersion).toBe(initialSessionVersion + 1);
    asUser(staff);
    const staffUser = { id: staff.id, email: staff.email, name: staff.name ?? '', role: 'platform_staff' as const };
    expect(await authz.hasPlatformPermission(staffUser, 'platform.support.manage')).toBe(false);
    expect(await authz.hasPlatformPermission(staffUser, 'platform.billing.view')).toBe(true);
  });
});
