/**
 * Verifies the approved policy: multiple independent real elections may coexist
 * when each has its own available entitlement. The database still enforces
 * one active entitlement assignment per election and one election per entitlement.
 */
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getDb, rowsOf } from '@/lib/db/client';

const enabled = process.env.TEST_DATABASE_URL ? describe : describe.skip;

enabled('concurrent real-election entitlements (integration)', () => {
  it('allows two simultaneous real elections for one organisation with separate entitlements', async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    const db = getDb();
    const suffix = crypto.randomUUID();
    const orgSlug = `concurrent-election-${suffix.slice(0, 8)}`;
    const org = rowsOf<{ id: string }>(await db.execute(sql`
      INSERT INTO organisations (name, slug, status)
      VALUES ('Concurrent election test', ${orgSlug}, 'active')
      RETURNING id
    `))[0]!;
    const createdElectionIds: string[] = [];
    const entitlementIds: string[] = [];
    try {
      const credits = rowsOf<{ id: string }>(await db.execute(sql`
        INSERT INTO election_entitlements (organisation_id, source, status)
        VALUES (${org.id}::uuid, 'manual_grant', 'available'),
               (${org.id}::uuid, 'manual_grant', 'available')
        RETURNING id
      `));
      entitlementIds.push(...credits.map((row) => row.id));
      expect(entitlementIds).toHaveLength(2);

      const elections = rowsOf<{ id: string; title: string }>(await db.execute(sql`
        INSERT INTO elections (organisation_id, election_kind, title, type, opens_at, closes_at, status)
        VALUES
          (${org.id}::uuid, 'real', 'Concurrent election A', 'candidate', now() + interval '1 day', now() + interval '2 days', 'draft'),
          (${org.id}::uuid, 'real', 'Concurrent election B', 'candidate', now() + interval '1 day', now() + interval '2 days', 'draft')
        RETURNING id, title
      `));
      createdElectionIds.push(...elections.map((row) => row.id));
      expect(createdElectionIds).toHaveLength(2);

      for (let index = 0; index < elections.length; index += 1) {
        const election = elections[index]!;
        const entitlementId = entitlementIds[index]!;
        await db.execute(sql`
          UPDATE election_entitlements SET status = 'reserved', updated_at = now()
          WHERE id = ${entitlementId}::uuid AND status = 'available'
        `);
        await db.execute(sql`
          INSERT INTO election_entitlement_assignments
            (entitlement_id, organisation_id, election_id, election_id_snapshot, election_title_snapshot, status)
          VALUES (
            ${entitlementId}::uuid, ${org.id}::uuid, ${election.id}::uuid,
            ${election.id}::uuid, ${election.title}, 'reserved'
          )
        `);
      }

      const activeCount = rowsOf<{ count: number }>(await db.execute(sql`
        SELECT count(*)::int AS count
        FROM elections
        WHERE organisation_id = ${org.id}::uuid
          AND election_kind = 'real' AND status IN ('draft', 'open', 'closed')
      `))[0]?.count;
      expect(Number(activeCount)).toBe(2);

      const index = rowsOf<{ exists: boolean }>(await db.execute(sql`
        SELECT EXISTS (
          SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public' AND indexname = 'election_one_active_real_cycle_per_org_uq'
        ) AS exists
      `))[0]?.exists;
      expect(index).toBe(false);

      await expect(db.execute(sql`
        INSERT INTO election_entitlement_assignments
          (entitlement_id, organisation_id, election_id_snapshot, election_title_snapshot, status)
        VALUES (
          ${entitlementIds[0]}::uuid, ${org.id}::uuid,
          ${crypto.randomUUID()}::uuid, 'Duplicate entitlement assignment', 'reserved'
        )
      `)).rejects.toThrow();
    } finally {
      for (const electionId of createdElectionIds) {
        await db.execute(sql`DELETE FROM election_entitlement_assignments WHERE election_id = ${electionId}::uuid`);
        await db.execute(sql`DELETE FROM elections WHERE id = ${electionId}::uuid`);
      }
      for (const entitlementId of entitlementIds) {
        await db.execute(sql`DELETE FROM election_entitlements WHERE id = ${entitlementId}::uuid`);
      }
      await db.execute(sql`DELETE FROM organisations WHERE id = ${org.id}::uuid`);
    }
  });
});
