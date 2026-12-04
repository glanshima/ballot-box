import Link from 'next/link';
import { AdminNav } from '@/components/AdminNav';
import { logout } from '@/lib/actions/login';
import { isSuper, requireAdminPage } from '@/lib/authz';
import { BrandMark } from '@/components/landing/BrandMark';
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdminPage(); // re-check: middleware is not the only guard
  const superAdmin = isSuper(user);

  return (
    <div className="min-h-dvh bg-slate-50">      <header className="topbar">        <div className="mx-auto flex h-14 max-w-5xl items-center gap-4 px-4">          <Link href="/admin" className="flex shrink-0 items-center gap-2.5 text-base font-bold tracking-tight text-indigo-950"><BrandMark className="h-9 w-9 rounded-lg bg-indigo-950 p-1"/><span>BallotBox</span></Link>          <AdminNav />          <details className="relative ml-auto shrink-0">            <summary className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-900" aria-label="Account menu">{user.email.slice(0, 1).toUpperCase()}</summary>            <div className="absolute right-0 top-12 z-50 min-w-56 rounded-surface border border-slate-200 bg-white p-2 shadow-card">              <p className="truncate px-3 py-2 text-xs text-slate-600">{user.email}</p>              <Link className="block rounded-lg px-3 py-2 text-sm hover:bg-slate-100" href="/admin/account">Account</Link>              {superAdmin && <Link className="block rounded-lg px-3 py-2 text-sm hover:bg-slate-100" href="/admin/admins">Admins</Link>}              <form action={logout}><button className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100" type="submit">Sign out</button></form>            </div>          </details>        </div>      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">{children}</main>
    </div>
  );
}
