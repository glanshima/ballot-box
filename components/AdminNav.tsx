'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function AdminNav({ superAdmin = false, organisationAdmin = false, platformStaff = false, canViewBilling = false, canViewElections = false, canViewOrganisations = false, mobile = false }: {
  superAdmin?: boolean; organisationAdmin?: boolean; platformStaff?: boolean; canViewBilling?: boolean; canViewElections?: boolean; canViewOrganisations?: boolean; mobile?: boolean;
}) {
  const pathname = usePathname();
  const showBilling = superAdmin || organisationAdmin || (platformStaff && canViewBilling);
  const showElections = !platformStaff || canViewElections;
  const showOrganisations = superAdmin || organisationAdmin || (platformStaff && canViewOrganisations);

  return (
    <nav aria-label="Admin" className={`flex items-center justify-center gap-1 text-sm ${mobile ? 'w-full md:hidden' : 'hidden flex-1 md:flex'}`}>
      {showElections && <Link href="/admin" aria-current={pathname === '/admin' || pathname.startsWith('/admin/elections') ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>Elections</Link>}
      {showOrganisations && <Link href="/admin/organisations" aria-current={pathname.startsWith('/admin/organisations') ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>Organisations</Link>}
      {showBilling && <Link href="/admin/billing" aria-current={pathname.startsWith('/admin/billing') ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>{superAdmin ? 'Platform Billing' : organisationAdmin ? 'Billing' : 'Finance'}</Link>}
      {superAdmin && <Link href="/admin/organisation-applications" aria-current={pathname.startsWith('/admin/organisation-applications') ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>Applications</Link>}
      {superAdmin && <Link href="/admin/platform-staff" aria-current={pathname.startsWith('/admin/platform-staff') ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>Platform Staff</Link>}
      {superAdmin && <Link href="/admin/admins" aria-current={pathname === '/admin/admins' ? 'page' : undefined} className={`tab whitespace-nowrap ${mobile ? 'flex-1 justify-center' : ''}`}>Organisation Admins</Link>}
    </nav>
  );
}
