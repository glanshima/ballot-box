import { afterEach, describe, expect, it, vi } from 'vitest';

const { authMock, getDbMock } = vi.hoisted(() => ({ authMock: vi.fn(), getDbMock: vi.fn() }));

vi.mock('@/auth', () => ({ auth: authMock }));
vi.mock('@/lib/db/client', () => ({ getDb: getDbMock }));

import { requireSystemAdminOrganisationAction } from '@/lib/authz';
import { startElectionEntitlementCheckout } from '@/lib/actions/billing';
import { admins } from '@/lib/db/schema';
import { assertCustomerCheckoutRole, billingSurfaceForRole } from '@/lib/payments/access';

function installUser(role: 'super_admin' | 'system_admin' | 'election_manager' | 'assistant_election_manager', assigned: boolean) {
  authMock.mockResolvedValue({ user: { id: 'admin-id', email: 'admin@example.test', name: 'Admin', role, sessionVersion: 1 } });
  const account = { isActive: true, accountStatus: 'active', role, sessionVersion: 1 };
  const db = {
    insert: vi.fn(),
    select: vi.fn(() => ({
      from: (table: unknown) => table === admins
        ? { where: () => ({ limit: async () => [account] }) }
        : { innerJoin: () => ({ where: () => ({ limit: async () => assigned ? [{ adminId: 'admin-id' }] : [] }) }) },
    })),
  };
  getDbMock.mockReturnValue(db);
  return db;
}

afterEach(() => vi.clearAllMocks());

describe('billing role separation', () => {
  it('routes Super Admin to platform billing and System Admin to organisation billing only', () => {
    expect(billingSurfaceForRole('super_admin')).toBe('platform');
    expect(billingSurfaceForRole('system_admin')).toBe('organisation');
    expect(billingSurfaceForRole('election_manager')).toBe('denied');
    expect(billingSurfaceForRole('assistant_election_manager')).toBe('denied');
  });

  it('does not allow Super Admin to initialize a customer checkout, even with an organisation ID', async () => {
    const db = installUser('super_admin', true);
    await expect(requireSystemAdminOrganisationAction('forged-organisation-id', 'organisation.payments.manage'))
      .rejects.toThrow(/Only an assigned System Admin/);
    expect(db.select).toHaveBeenCalledTimes(1); // only the authenticated admin row; no organisation lookup

    const form = new FormData();
    form.set('organisationId', 'forged-organisation-id');
    const result = await startElectionEntitlementCheckout(null, form);
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Only an assigned System Admin/) });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it.each(['election_manager', 'assistant_election_manager'] as const)('%s cannot initialize a customer checkout', async (role) => {
    installUser(role, true);
    await expect(requireSystemAdminOrganisationAction('organisation-id', 'organisation.payments.manage'))
      .rejects.toThrow(/Only an assigned System Admin/);
  });

  it('allows a System Admin only when the requested organisation has an active assignment', async () => {
    const assignedDb = installUser('system_admin', true);
    await expect(requireSystemAdminOrganisationAction('assigned-organisation', 'organisation.payments.manage'))
      .resolves.toMatchObject({ role: 'system_admin' });
    expect(assignedDb.select).toHaveBeenCalledTimes(2);

    installUser('system_admin', false);
    await expect(requireSystemAdminOrganisationAction('forged-unassigned-organisation', 'organisation.payments.manage'))
      .rejects.toThrow(/do not have permission/);
  });

  it('keeps the customer checkout role guard explicit', () => {
    expect(() => assertCustomerCheckoutRole('system_admin')).not.toThrow();
    expect(() => assertCustomerCheckoutRole('super_admin')).toThrow(/Only an assigned System Admin/);
  });
});
