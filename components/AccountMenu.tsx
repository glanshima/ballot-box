'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { logout } from '@/lib/actions/login';

export function AccountMenu({ email, superAdmin, organisationAdmin = false, platformStaff = false, roleLabel }: { email: string; superAdmin: boolean; organisationAdmin?: boolean; platformStaff?: boolean; roleLabel?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', keydown); };
  }, [open]);
  return <div ref={root} className="relative ml-auto shrink-0">
    <button type="button" className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-900" aria-label="Account menu" aria-expanded={open} aria-controls="account-menu" onClick={() => setOpen((value) => !value)}>{email.slice(0, 1).toUpperCase()}</button>
    {open && <div id="account-menu" className="absolute right-0 top-12 z-50 min-w-56 rounded-surface border border-slate-200 bg-white p-2 shadow-card">
      <p className="px-3 pt-2 text-xs font-semibold text-slate-800">{superAdmin ? 'Administrator' : platformStaff ? roleLabel ?? 'Platform Staff' : organisationAdmin ? 'System Admin' : 'Administrator'}</p>
      <p className="truncate px-3 pb-2 text-xs text-slate-600">{email}</p>
      <Link onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 text-sm hover:bg-slate-100" href="/admin/account">Account</Link>
      {(superAdmin || organisationAdmin) && <Link onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 text-sm hover:bg-slate-100" href="/admin/organisations">Organisations</Link>}
      {superAdmin && <Link onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 text-sm hover:bg-slate-100" href="/admin/admins">Organisation Admins</Link>}
      {superAdmin && <Link onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2 text-sm hover:bg-slate-100" href="/admin/platform-staff">Platform Staff</Link>}
      <form action={logout}><button className="block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100" type="submit">Sign out</button></form>
    </div>}
  </div>;
}
