import { and, asc, eq, gt, lte, or, isNull } from 'drizzle-orm';
import type { AdminUser } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, organisations } from '@/lib/db/schema';

/** Lists only organisations currently assigned to the signed-in System Admin. */
export async function billingOrganisationsForSystemAdmin(user: AdminUser) {
  if (user.role !== 'system_admin') throw new Error('Organisation billing is restricted to System Admins.');
  const now = new Date();
  return getDb().select({ id: organisations.id, name: organisations.name })
    .from(organisations).innerJoin(adminOrganisationAssignments, eq(adminOrganisationAssignments.organisationId, organisations.id))
    .where(and(
      eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.status, 'active'),
      eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now),
      or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)),
    )).orderBy(asc(organisations.name));
}
