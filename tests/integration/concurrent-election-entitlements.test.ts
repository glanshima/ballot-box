/**
 * Integration coverage for independent concurrent real-election entitlement reservations.
 * Runs only against the isolated TEST_DATABASE_URL database.
 */
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
let db: ReturnType<typeof import('@/lib/db/client').getDb>;
let s: typeof import('@/lib/db/schema');
let entitlements: typeof import('@/lib/entitlements');
const organisationIds: string[] = [];
const adminIds: string[] = [];
const electionIds: string[] = [];
const entitlementIdsByOrganisation = new Map<string, string[]>();

async function fixture(credits: number) {
  const [org] = await db.insert(s.organisations).values({
    name: 'Concurrent entitlement integration',
    slug: `it-entitlement-${crypto.randomUUID()}`,
    status: 'active',
  }).returning();
  organisationIds.push(org!.id);
  const [admin] = await db.insert(s.admins).values({
    name: 'Entitlement Integration Admin',
    email: `it-entitlement-${crypto.randomUUID()}@test.invalid`,
    passwordHash: 'integration-test-not-a-password',
    role: 'super_admin',
    accountStatus: 'active',
    isActive: true,
  }).returning();
  adminIds.push(admin!.id);
  const entitlementIds: string[] = [];
  for (let i = 0; i < credits; i++) {
    const [order] = await db.insert(s.electionOrders).values({
      organisationId: org!.id,
      amountMinor: 2_000_000,
      currency: 'NGN',
      paymentMethod: 'bank_transfer',
      status: 'paid',
      createdByAdminId: admin!.id,
    }).returning();
    const [entitlement] = await db.insert(s.electionEntitlements).values({
      organisationId: org!.id,
      source: 'purchase',
      orderId: order!.id,
      status: 'available',
      issuedByAdminId: admin!.id,
    }).returning({ id: s.electionEntitlements.id });
    entitlementIds.push(entitlement!.id);
  }
  entitlementIdsByOrganisation.set(org!.id, entitlementIds);
  return org!.id;
}

d('concurrent election entitlement reservations (integration)', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = url!;
    db = (await import('@/lib/db/client')).getDb();
    s = await import('@/lib/db/schema');
    entitlements = await import('@/lib/entitlements');
  });

  afterAll(async () => {
    if (organisationIds.length) {
      if (electionIds.length) await db.delete(s.electionEntitlementAssignments).where(inArray(s.electionEntitlementAssignments.electionIdSnapshot, electionIds));
      if (electionIds.length) await db.delete(s.elections).where(inArray(s.elections.id, electionIds));
      await db.delete(s.electionEntitlements).where(inArray(s.electionEntitlements.organisationId, organisationIds));
      await db.delete(s.electionOrders).where(inArray(s.electionOrders.organisationId, organisationIds));
      await db.delete(s.organisations).where(inArray(s.organisations.id, organisationIds));
    }
    if (adminIds.length) await db.delete(s.admins).where(inArray(s.admins.id, adminIds));
  });

  it('allows five concurrent independent reservations when five entitlements are available', async () => {
    const organisationId = await fixture(5);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => entitlements.reserveRealElectionEntitlement(organisationId)));
    const claimed = results.filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled').map((r) => r.value);
    expect(claimed).toHaveLength(5);
    expect(new Set(claimed).size).toBe(5);
    const rows = await db.select().from(s.electionEntitlements).where(inArray(s.electionEntitlements.id, entitlementIdsByOrganisation.get(organisationId)!));
    expect(rows.filter((row) => row.status === 'reserved')).toHaveLength(5);
  });

  it('allows exactly four of five concurrent reservations when four entitlements are available', async () => {
    const organisationId = await fixture(4);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => entitlements.reserveRealElectionEntitlement(organisationId)));
    const claimed = results.filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled').map((r) => r.value);
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(claimed).toHaveLength(4);
    expect(new Set(claimed).size).toBe(4);
    expect(rejected).toHaveLength(1);
    const rows = await db.select().from(s.electionEntitlements).where(eq(s.electionEntitlements.organisationId, organisationId));
    expect(rows.filter((row) => row.status === 'reserved')).toHaveLength(4);
    expect(rows.filter((row) => row.status === 'available')).toHaveLength(0);
  });

  it('never reserves the same entitlement twice, even under concurrent requests', async () => {
    const organisationId = await fixture(1);
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => entitlements.reserveRealElectionEntitlement(organisationId)));
    const claimed = results.filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled').map((r) => r.value);
    expect(claimed).toHaveLength(1);
    expect(new Set(claimed).size).toBe(1);
  });

  it('assigns one reserved paid entitlement to each independent real election', async () => {
    const organisationId = await fixture(2);
    const claimed = await Promise.all([
      entitlements.reserveRealElectionEntitlement(organisationId),
      entitlements.reserveRealElectionEntitlement(organisationId),
    ]);
    const ids: string[] = [];
    for (const [index, credit] of claimed.entries()) {
      const [election] = await db.insert(s.elections).values({
        organisationId,
        title: `Concurrent real election ${index + 1}`,
        type: 'candidate',
        electionKind: 'real',
        status: 'draft',
        opensAt: new Date(Date.now() + 60_000),
        closesAt: new Date(Date.now() + 3_600_000),
      }).returning();
      ids.push(election!.id);
      electionIds.push(election!.id);
      await entitlements.assignReservedEntitlement({ entitlementId: credit, organisationId, electionId: election!.id });
    }
    const assignments = await db.select().from(s.electionEntitlementAssignments)
      .where(inArray(s.electionEntitlementAssignments.electionId, ids));
    expect(assignments).toHaveLength(2);
    expect(new Set(assignments.map((row) => row.entitlementId)).size).toBe(2);
    expect(new Set(assignments.map((row) => row.electionId)).size).toBe(2);
  });

  it('consumes only the selected election entitlement when that election is published', async () => {
    const organisationId = await fixture(2);
    const credits = await Promise.all([
      entitlements.reserveRealElectionEntitlement(organisationId),
      entitlements.reserveRealElectionEntitlement(organisationId),
    ]);
    const ids: string[] = [];
    for (const [index, credit] of credits.entries()) {
      const [election] = await db.insert(s.elections).values({
        organisationId,
        title: `Publish isolation election ${index + 1}`,
        type: 'candidate',
        electionKind: 'real',
        status: 'closed',
        opensAt: new Date(Date.now() - 3_600_000),
        closesAt: new Date(Date.now() - 60_000),
      }).returning();
      ids.push(election!.id);
      electionIds.push(election!.id);
      await entitlements.assignReservedEntitlement({ entitlementId: credit, organisationId, electionId: election!.id });
    }
    expect(await entitlements.publishElectionWithEntitlement(ids[0]!, false)).toBe(true);
    const assignments = await db.select().from(s.electionEntitlementAssignments)
      .where(inArray(s.electionEntitlementAssignments.electionId, ids));
    expect(assignments.find((row) => row.electionId === ids[0])?.status).toBe('consumed');
    expect(assignments.find((row) => row.electionId === ids[1])?.status).toBe('reserved');
    const rows = await db.select().from(s.electionEntitlements)
      .where(inArray(s.electionEntitlements.id, credits));
    expect(rows.filter((row) => row.status === 'consumed')).toHaveLength(1);
    expect(rows.filter((row) => row.status === 'reserved')).toHaveLength(1);
  });

});
