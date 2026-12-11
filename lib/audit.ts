import { eq } from 'drizzle-orm';
import { getAdminUser } from './authz';
import { getDb } from './db/client';
import { auditLog, elections } from './db/schema';

/**
 * Append-only audit trail. Never put raw tokens, full voter emails or ballot
 * contents in `meta`.
 */
export async function logAudit(entry: {
  actor: string;
  actorId?: string | null;
  action: string;
  electionId?: string | null;
  organisationId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  meta?: Record<string, unknown>;
}) {
  const [authenticatedActor, election] = await Promise.all([
    entry.actorId ? Promise.resolve(null) : getAdminUser().catch(() => null),
    entry.organisationId || !entry.electionId
      ? Promise.resolve(null)
      : getDb().select({ organisationId: elections.organisationId }).from(elections).where(eq(elections.id, entry.electionId)).limit(1).then((rows) => rows[0] ?? null),
  ]);
  await getDb().insert(auditLog).values({
    actor: entry.actor,
    actorId: entry.actorId ?? authenticatedActor?.id ?? null,
    action: entry.action,
    electionId: entry.electionId ?? null,
    organisationId: entry.organisationId ?? election?.organisationId ?? null,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    meta: entry.meta ?? {},
  });
}
