import Link from 'next/link';
import { AdminNav } from '@/components/AdminNav';import { AccountMenu } from '@/components/AccountMenu';import { isSuper, requireAdminPage } from '@/lib/authz';
import { BrandMark } from '@/components/landing/BrandMark';
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdminPage(); // re-check: middleware is not the only guard
  const superAdmin = isSuper(user);
  const organisationAdmin = user.role === 'system_admin';
  return (
    <div className="min-h-dvh bg-slate-50">      <header className="topbar">        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 sm:gap-4">          <Link href="/admin" className="flex shrink-0 items-center gap-2.5 text-base font-bold tracking-tight text-indigo-950"><BrandMark className="h-9 w-9 rounded-lg bg-indigo-950 p-1"/><span>BallotBox</span></Link>          <AdminNav superAdmin={superAdmin} organisationAdmin={organisationAdmin} />          <AccountMenu email={user.email} superAdmin={superAdmin} organisationAdmin={organisationAdmin} />        </div>        <div className="border-t border-slate-200 md:hidden">          <div className="mx-auto flex max-w-5xl px-4 py-0.5">            <AdminNav superAdmin={superAdmin} organisationAdmin={organisationAdmin} mobile />          </div>        </div>      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">{children}</main>
    </div>
  );
}
