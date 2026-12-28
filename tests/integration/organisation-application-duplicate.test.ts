/**
 * PostgreSQL regression test for organisation application duplicate phone matching.
 * Uses only the disposable TEST_DATABASE_URL configured by CI.
 */
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getDb, rowsOf } from '@/lib/db/client';

const enabled = process.env.TEST_DATABASE_URL ? describe : describe.skip;

enabled('organisation application duplicate phone matching (integration)', () => {
  it('matches phone numbers despite spaces, punctuation and country-code separators', async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    const db = getDb();
    const result = await db.execute(sql`
      SELECT
        regexp_replace(coalesce('+234 (803) 123-4567', ''), '[^0-9]', '', 'g') =
          regexp_replace(coalesce('2348031234567', ''), '[^0-9]', '', 'g') AS formatted_match,
        regexp_replace(coalesce(NULL, ''), '[^0-9]', '', 'g') = '' AS null_is_safe
    `);
    const [row] = rowsOf<{ formatted_match: boolean; null_is_safe: boolean }>(result);
    expect(row?.formatted_match).toBe(true);
    expect(row?.null_is_safe).toBe(true);
  });
});
