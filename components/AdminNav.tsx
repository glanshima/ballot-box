'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function AdminNav({ superAdmin = false }: { superAdmin?: boolean }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Admin" className="flex-1 text-sm">
      <Link href="/admin" aria-current={pathname === '/admin' || pathname.startsWith('/admin/elections') ? 'page' : undefined} className="tab" >Elections</Link>
      {superAdmin && <Link href="/admin/admins" aria-current={pathname === '/admin/admins' ? 'page' : undefined} className="tab">Admins</Link>}
    </nav>
  );
}
