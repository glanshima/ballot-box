import { and, asc, eq, gt, lte, or, isNull } from 'drizzle-orm';
import type { AdminUser } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, organisations } from '@/lib/db/schema';

/** Lists only organisations currently assigned to the signed-in System Admin. */
export async function billingOrganisationsForSystemAdmin(user: AdminUser) {
  const now = new Date();
  return getDb().select({ id: organisations.id, name: organisations.name })
    .from(organisations).innerJoin(adminOrganisationAssignments, eq(adminOrganisationAssignments.organisationId, organisations.id))
    .where(and(
      eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.role, 'system_admin'), eq(adminOrganisationAssignments.status, 'active'),
      eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now),
      or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)),
    )).orderBy(asc(organisations.name));
}
