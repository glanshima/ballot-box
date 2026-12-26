import Link from 'next/link';
import { AdminNav } from '@/components/AdminNav';import { AccountMenu } from '@/components/AccountMenu';import { hasPlatformPermission, isSuper, requireAdminPage } from '@/lib/authz';
import { BallotBoxBrand } from '@/components/BallotBoxBrand';export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdminPage(); // re-check: middleware is not the only guard
  const superAdmin = isSuper(user);
  const organisationAdmin = user.role === 'system_admin';
  const platformStaff = user.role === 'platform_staff';
  const canViewBilling = platformStaff ? await hasPlatformPermission(user, 'platform.billing.view') || await hasPlatformPermission(user, 'platform.billing.finance_review') || await hasPlatformPermission(user, 'platform.billing.final_decision') : false;
  return (
    <div className="min-h-dvh bg-slate-50">      <header className="topbar">        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 sm:gap-4">          <Link href="/admin" aria-label="BallotBox admin home" className="flex shrink-0 items-center"><BallotBoxBrand variant="admin" /></Link>          <AdminNav superAdmin={superAdmin} organisationAdmin={organisationAdmin} platformStaff={platformStaff} canViewBilling={canViewBilling} />          <AccountMenu email={user.email} superAdmin={superAdmin} organisationAdmin={organisationAdmin} platformStaff={platformStaff} />        </div>        <div className="border-t border-slate-200 md:hidden">          <div className="mx-auto flex max-w-5xl px-4 py-0.5">            <AdminNav superAdmin={superAdmin} organisationAdmin={organisationAdmin} platformStaff={platformStaff} canViewBilling={canViewBilling} mobile />          </div>        </div>      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">{children}</main>
    </div>
  );
}
