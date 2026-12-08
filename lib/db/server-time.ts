import { sql } from 'drizzle-orm';
import { getDb, rowsOf } from './client';

/** Ask PostgreSQL for the clock used by server-side election lifecycle checks. */
export async function getDatabaseNow(): Promise<Date> {
  const row = rowsOf<{ now: string }>(await getDb().execute(sql`SELECT now() AS now`))[0];
  if (!row?.now) throw new Error('Could not read the database clock.');
  return new Date(row.now);
}
