import { sql } from 'drizzle-orm';
import { AppError } from '@/lib/action-utils';
import { getDb, rowsOf } from '@/lib/db/client';

type ClaimedEntitlement = { id: string };

export async function reserveRealElectionEntitlement(organisationId: string): Promise<string> {
  // A waiting statement can retain a snapshot from before the previous lock
  // holder commits. Retry an empty result in a fresh statement so that a
  // transient stale snapshot is not mistaken for a genuinely exhausted pool.
  const maxAttempts = 6;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const result = await getDb().execute(sql`
      WITH organisation_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(
          hashtextextended('election-entitlement:' || ${organisationId}::text, 0)
        )
      ), candidate AS (
        SELECT e.id
        FROM election_entitlements e
        CROSS JOIN organisation_lock
        WHERE e.organisation_id = ${organisationId}::uuid
          AND e.source <> 'demo'
          AND e.status = 'available'
          AND (e.expires_at IS NULL OR e.expires_at > now())
        ORDER BY e.issued_at, e.id
        FOR UPDATE OF e
        LIMIT 1
      )
      UPDATE election_entitlements e
      SET status = 'reserved', updated_at = now()
      FROM candidate c
      WHERE e.id = c.id
      RETURNING e.id
    `);
    const claimed = rowsOf<ClaimedEntitlement>(result)[0];
    if (claimed) return claimed.id;
    if (attempt < maxAttempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }

  throw new AppError('No paid election entitlement is available. Purchase an election entitlement before creating a real election.', { code: 'ELC_ENTITLEMENT_REQUIRED' });
}

export async function assignReservedEntitlement(input: {
  entitlementId: string;
  organisationId: string;
  electionId: string;
}) {
  const result = await getDb().execute(sql`
    INSERT INTO election_entitlement_assignments
      (entitlement_id, organisation_id, election_id, election_id_snapshot, election_title_snapshot, status)
    SELECT e.id, e.organisation_id, election.id, election.id, election.title, 'reserved'
    FROM election_entitlements e
    JOIN elections election ON election.id = ${input.electionId}::uuid
    WHERE e.id = ${input.entitlementId}::uuid
      AND e.organisation_id = ${input.organisationId}::uuid
      AND e.status = 'reserved'
      AND e.source <> 'demo'
      AND election.organisation_id = e.organisation_id
      AND election.election_kind = 'real'
    RETURNING id
  `);
  if (rowsOf(result).length !== 1) {
    throw new AppError('The election entitlement could not be assigned safely. Please retry.');
  }
}

export async function releaseUnassignedReservation(entitlementId: string) {
  await getDb().execute(sql`
    UPDATE election_entitlements
    SET status = 'available', updated_at = now()
    WHERE id = ${entitlementId}::uuid
      AND status = 'reserved'
      AND NOT EXISTS (
        SELECT 1 FROM election_entitlement_assignments a
        WHERE a.entitlement_id = election_entitlements.id
          AND a.status IN ('reserved', 'consumed')
      )
  `);
}

/** Consume a reserved real-election credit and publish atomically. */
export async function publishElectionWithEntitlement(electionId: string, resultsPublic: boolean) {
  const result = await getDb().execute(sql`
    WITH target AS MATERIALIZED (
      SELECT id
      FROM elections
      WHERE id = ${electionId}::uuid AND status = 'closed' AND election_kind = 'real'
      FOR UPDATE
    ), assignment AS MATERIALIZED (
      SELECT a.id, a.entitlement_id
      FROM election_entitlement_assignments a
      JOIN target e ON e.id = a.election_id
      WHERE a.status = 'reserved'
      FOR UPDATE
    ), entitlement AS MATERIALIZED (
      SELECT e.id
      FROM election_entitlements e
      JOIN assignment a ON a.entitlement_id = e.id
      WHERE e.status = 'reserved'
      FOR UPDATE
    ), consumed_entitlement AS (
      UPDATE election_entitlements e
      SET status = 'consumed', updated_at = now()
      FROM entitlement x
      WHERE e.id = x.id
      RETURNING e.id
    ), consumed_assignment AS (
      UPDATE election_entitlement_assignments a
      SET status = 'consumed', consumed_at = now(), updated_at = now()
      FROM assignment x
      WHERE a.id = x.id
        AND EXISTS (SELECT 1 FROM consumed_entitlement e WHERE e.id = a.entitlement_id)
      RETURNING a.id
    ), changed AS (
      UPDATE elections e
      SET status = 'published', results_public = ${resultsPublic}
      FROM target t
      WHERE e.id = t.id
        AND EXISTS (SELECT 1 FROM consumed_assignment)
      RETURNING e.id
    )
    SELECT id FROM changed
  `);
  return rowsOf<{ id: string }>(result).length === 1;
}
