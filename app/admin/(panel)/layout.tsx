import Link from 'next/link';
import { cookies } from 'next/headers';
import { OrganisationSwitcher } from '@/components/OrganisationSwitcher';
import { AdminNav } from '@/components/AdminNav';import { AccountMenu } from '@/components/AccountMenu';import { and, asc, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { hasPlatformPermission, isSuper, requireAdminPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { adminOrganisationAssignments, organisations, platformAdminRoleAssignments, platformRoles } from '@/lib/db/schema';
import { BallotBoxBrand } from '@/components/BallotBoxBrand';export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdminPage(); // re-check: middleware is not the only guard
  const superAdmin = isSuper(user);
  const now = new Date();
  const organisationAdmin = user.role !== 'super_admin' && (await getDb().select({ adminId: adminOrganisationAssignments.adminId })
    .from(adminOrganisationAssignments).innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.role, 'system_admin'), eq(adminOrganisationAssignments.status, 'active'), eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now), or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)))).limit(1)).length > 0;
  const platformStaff = user.role === 'platform_staff';
  const assignedOrganisations = !superAdmin ? await getDb().select({ id: organisations.id, name: organisations.name, role: adminOrganisationAssignments.role })
    .from(adminOrganisationAssignments).innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(eq(adminOrganisationAssignments.adminId, user.id), eq(adminOrganisationAssignments.status, 'active'), eq(organisations.status, 'active'), lte(adminOrganisationAssignments.effectiveAt, now), or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)))) : [];
  const cookieStore = await cookies();
  const savedOrganisationId = cookieStore.get('ballotbox_active_organisation')?.value ?? null;
  const activeOrganisationId = assignedOrganisations.some((item) => item.id === savedOrganisationId) ? savedOrganisationId : assignedOrganisations.length === 1 ? assignedOrganisations[0]?.id ?? null : null;
  const canViewBilling = organisationAdmin || (platformStaff ? await hasPlatformPermission(user, 'platform.billing.view') || await hasPlatformPermission(user, 'platform.billing.finance_review') || await hasPlatformPermission(user, 'platform.billing.final_decision') : false);
  const canViewElections = organisationAdmin || (platformStaff ? await hasPlatformPermission(user, 'platform.elections.view') : false);
  const canViewOrganisations = organisationAdmin || (platformStaff ? await hasPlatformPermission(user, 'platform.organisations.view') : false);
  const staffRoles = platformStaff ? await getDb().select({ name: platformRoles.name }).from(platformAdminRoleAssignments)
    .innerJoin(platformRoles, eq(platformRoles.id, platformAdminRoleAssignments.roleId)).where(eq(platformAdminRoleAssignments.adminId, user.id)).orderBy(asc(platformRoles.name)) : [];
  const roleLabel = staffRoles.map((role) => `Admin - ${role.name}`).join(', ') || 'Platform Staff';
  return (
    <div className="min-h-dvh bg-slate-50">      <header className="topbar">        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 sm:gap-4">          <Link href="/admin" aria-label="BallotBox admin home" className="flex shrink-0 items-center"><BallotBoxBrand variant="admin" /></Link>          <AdminNav superAdmin={superAdmin} organisationAdmin={organisationAdmin} platformStaff={platformStaff} canViewBilling={canViewBilling} canViewElections={canViewElections} canViewOrganisations={canViewOrganisations} />          <OrganisationSwitcher organisations={assignedOrganisations} activeOrganisationId={activeOrganisationId} />
          <AccountMenu email={user.email} superAdmin={superAdmin} organisationAdmin={organisationAdmin} platformStaff={platformStaff} roleLabel={roleLabel} />        </div>        <div className="border-t border-slate-200 md:hidden">          <div className="mx-auto flex max-w-5xl px-4 py-0.5">            <AdminNav superAdmin={superAdmin} organisationAdmin={organisationAdmin} platformStaff={platformStaff} canViewBilling={canViewBilling} canViewElections={canViewElections} canViewOrganisations={canViewOrganisations} mobile />          </div>        </div>      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">{children}</main>
    </div>
  );
}
