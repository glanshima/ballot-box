'use server';

import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AppError } from '@/lib/action-utils';
import { logAudit } from '@/lib/audit';
import { requireAdminAction } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, organisations } from '@/lib/db/schema';

const ACTIVE_ORGANISATION_COOKIE = 'ballotbox_active_organisation';

export async function switchActiveOrganisation(formData: FormData): Promise<void> {
  const user = await requireAdminAction();
  const organisationId = String(formData.get('organisationId') ?? '').trim();
  const confirmation = String(formData.get('confirmation') ?? '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organisationId)) {
    throw new AppError('Choose a valid destination organisation.');
  }
  if (confirmation !== organisationId) throw new AppError('The organisation ID does not match. No switch was made.');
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
  if (!destination) throw new AppError('You no longer have an active assignment to that organisation. No switch was made.');
  const cookieStore = await cookies();
  const previousOrganisationId = cookieStore.get(ACTIVE_ORGANISATION_COOKIE)?.value ?? null;
  cookieStore.set(ACTIVE_ORGANISATION_COOKIE, destination.id, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 60 * 60 * 8,
  });
  await logAudit({
    actor: user.email, actorId: user.id, action: 'organisation.context.switch',
    organisationId: destination.id, targetType: 'organisation', targetId: destination.id,
    meta: { previousOrganisationId, destinationOrganisationId: destination.id, destinationRole: destination.role },
  });
  redirect('/admin');
}
