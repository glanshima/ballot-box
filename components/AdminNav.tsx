'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function AdminNav({ superAdmin = false, organisationAdmin = false, mobile = false }: { superAdmin?: boolean; organisationAdmin?: boolean; mobile?: boolean }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Admin" className={`flex items-center justify-center gap-1 text-sm ${mobile ? 'w-full md:hidden' : 'hidden flex-1 md:flex'}`}>
      <Link href="/admin" aria-current={pathname === '/admin' || pathname.startsWith('/admin/elections') ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>Elections</Link>
      {(superAdmin || organisationAdmin) && <Link href="/admin/organisations" aria-current={pathname.startsWith('/admin/organisations') ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>Organisations</Link>}
      {(superAdmin || organisationAdmin) && <Link href="/admin/billing" aria-current={pathname.startsWith('/admin/billing') ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>{superAdmin ? 'Platform Billing' : 'Billing'}</Link>}
      {superAdmin && <Link href="/admin/admins" aria-current={pathname === '/admin/admins' ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>Admins</Link>}
    </nav>
  );
}
