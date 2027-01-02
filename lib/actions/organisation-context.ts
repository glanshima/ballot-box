'use server';

import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { logAudit } from '@/lib/audit';
import { requireAdminAction } from '@/lib/authz';
import { signOrganisationContext, verifyOrganisationContext } from '@/lib/organisation-context-token';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, organisations } from '@/lib/db/schema';

const ACTIVE_ORGANISATION_COOKIE = 'ballotbox_active_organisation';

export async function switchActiveOrganisation(formData: FormData): Promise<void> {
  const user = await requireAdminAction();
  const organisationId = String(formData.get('organisationId') ?? '');
  const confirmation = String(formData.get('confirmation') ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organisationId)) {
    redirect('/admin/select-organisation?error=invalid');
  }
  if (confirmation !== organisationId) redirect('/admin/select-organisation?error=mismatch');
  const now = new Date();
  const [destination] = await getDb().select({
    id: organisations.id, name: organisations.name, role: adminOrganisationAssignments.role,
  }).from(adminOrganisationAssignments)
    .innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(
      eq(adminOrganisationAssignments.adminId, user.id),
      eq(adminOrganisationAssignments.organisationId, organisationId),
      eq(adminOrganisationAssignments.status, 'active'),
      eq(organisations.status, 'active'),
      lte(adminOrganisationAssignments.effectiveAt, now),
      or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)),
    )).limit(1);
  if (!destination) redirect('/admin/select-organisation?error=assignment');
  const cookieStore = await cookies();
  const previousOrganisationId = verifyOrganisationContext(cookieStore.get(ACTIVE_ORGANISATION_COOKIE)?.value, user.id);
  cookieStore.set(ACTIVE_ORGANISATION_COOKIE, signOrganisationContext(user.id, destination.id), {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 8,
  });
  await logAudit({
    actor: user.email, actorId: user.id, action: 'organisation.context.switch',
    organisationId: destination.id, targetType: 'organisation', targetId: destination.id,
    meta: { previousOrganisationId, destinationOrganisationId: destination.id, destinationRole: destination.role },
  });
  redirect('/admin');
}
