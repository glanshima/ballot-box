import type { AdminRole } from '@/lib/db/schema';
import { AppError } from '@/lib/action-utils';

export type BillingSurface = 'platform' | 'organisation' | 'denied';

export function billingSurfaceForRole(role: AdminRole): BillingSurface {
  if (role === 'super_admin' || role === 'platform_staff') return 'platform';
  if (role === 'system_admin') return 'organisation';
  return 'denied';
}

export function assertCustomerCheckoutRole(role: AdminRole): void {
  if (role !== 'system_admin') throw new AppError('Only an assigned System Admin can purchase an election entitlement.');
}
