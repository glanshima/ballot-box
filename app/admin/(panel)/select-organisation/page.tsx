import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, organisations } from '@/lib/db/schema';
import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';

export const metadata = { title: 'Select organisation' };

export default async function SelectOrganisationPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireAdminPage();
  const params = await searchParams;
  const active = (await cookies()).get('ballotbox_active_organisation')?.value;
  const now = new Date();
  const assignments = user.role === 'super_admin' ? [] : await getDb().select({ id: organisations.id })
    .from(adminOrganisationAssignments).innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.status, 'active'), eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now), or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now))));
  if (active && assignments.some((item) => item.id === active)) redirect('/admin');
  if (assignments.length === 1) redirect('/admin');
  const errorMessage = params.error === 'mismatch' ? 'The ID entered did not match. Your current organisation was not changed.' : params.error === 'assignment' ? 'That organisation is no longer assigned to your account. Your current organisation was not changed.' : params.error === 'invalid' ? 'The destination organisation ID was invalid. Your current organisation was not changed.' : null;
  return <section className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
    <h1 className="text-lg font-semibold text-slate-900">Select an organisation</h1>
    <p className="mt-2 text-sm leading-6 text-slate-600">Your administrator account is assigned to more than one organisation. Use the organisation selector in the header, choose the organisation you want to work in, and confirm by entering its exact organisation ID. You cannot continue to the monitoring dashboard until an organisation has been selected.</p>
    {errorMessage && <p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{errorMessage}</p>}
  </section>;
}
