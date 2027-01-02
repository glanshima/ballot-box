/**
 * PostgreSQL regression coverage for organisation application duplicate matching
 * and concurrent approval provisioning. Uses only TEST_DATABASE_URL.
 */
import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { getDb, rowsOf } from '@/lib/db/client';

const enabled = process.env.TEST_DATABASE_URL ? describe : describe.skip;

enabled('organisation application duplicate checks (integration)', () => {
  it('normalises phone numbers and website hosts consistently', async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    const db = getDb();
    const result = await db.execute(sql`
      SELECT
        regexp_replace(coalesce('+234 (803) 123-4567', ''), '[^0-9]', '', 'g') =
          regexp_replace(coalesce('2348031234567', ''), '[^0-9]', '', 'g') AS formatted_phone_match,
        regexp_replace(split_part(regexp_replace(lower('https://www.example.org/path'), '^https?://', ''), '/', 1), '^www\\.', '') =
          regexp_replace(split_part(regexp_replace(lower('example.org'), '^https?://', ''), '/', 1), '^www\\.', '') AS website_host_match,
        regexp_replace(coalesce(NULL, ''), '[^0-9]', '', 'g') = '' AS null_phone_is_safe
    `);
    const [row] = rowsOf<{ formatted_phone_match: boolean; website_host_match: boolean; null_phone_is_safe: boolean }>(result);
    expect(row?.formatted_phone_match).toBe(true);
    expect(row?.website_host_match).toBe(true);
    expect(row?.null_phone_is_safe).toBe(true);
  });

  it('serializes concurrent provisioning on a shared organisation phone identity', async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    const db = getDb();
    const suffix = crypto.randomUUID().replace(/\D/g, '').slice(0, 8);
    const phone = `+234 803 ${suffix}`;
    const phoneDigits = phone.replace(/\D/g, '');
    const createdIds: string[] = [];

    const provision = async (label: string) => {
      const results = await db.batch([
        // This lock statement and the following duplicate query/insert run in
        // one Neon HTTP batch transaction. The second statement receives a
        // fresh READ COMMITTED snapshot after any competing lock holder commits.
        db.execute(sql`
          SELECT pg_advisory_xact_lock(hashtext('org-phone:' || ${phoneDigits}))
        `),
        db.execute(sql`
          INSERT INTO organisations (name, slug, status, contact_phone)
          SELECT ${`Duplicate race ${label} ${suffix}`}, ${`duplicate-race-${label}-${suffix}`}, 'active', ${phone}
          WHERE NOT EXISTS (
            SELECT 1 FROM organisations existing
            WHERE regexp_replace(coalesce(existing.contact_phone, ''), '[^0-9]', '', 'g') = ${phoneDigits}
          )
          RETURNING id
        `),
      ]);
      return rowsOf<{ id: string }>(results[1]!);
    };

    try {
      const raced = await Promise.all([provision('A'), provision('B')]);
      const winners = raced.flat();
      createdIds.push(...winners.map((row) => row.id));
      expect(winners).toHaveLength(1);
    } finally {
      if (createdIds.length) {
        const organisationId = createdIds[0]!;
        // Provisioning may issue an entitlement as part of creating the
        // organisation. Remove dependent rows in FK-safe order; never weaken
        // production constraints just to make this test fixture disposable.
        await db.execute(sql`
          DELETE FROM election_entitlement_assignments
          WHERE organisation_id = ${organisationId}::uuid
        `);
        await db.execute(sql`
          DELETE FROM election_entitlements
          WHERE organisation_id = ${organisationId}::uuid
        `);
        await db.execute(sql`
          DELETE FROM election_orders
          WHERE organisation_id = ${organisationId}::uuid
        `);
        await db.execute(sql`
          DELETE FROM organisations WHERE id = ${organisationId}::uuid
        `);
      }
    }
  });
});
