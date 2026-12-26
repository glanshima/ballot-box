import { afterEach, describe, expect, it, vi } from 'vitest';

const {
  getAdminUserMock,
  hasPlatformPermissionMock,
  requireSystemAdminOrganisationActionMock,
  getDbMock,
} = vi.hoisted(() => ({
  getAdminUserMock: vi.fn(),
  hasPlatformPermissionMock: vi.fn(),
  requireSystemAdminOrganisationActionMock: vi.fn(),
  getDbMock: vi.fn(),
}));

vi.mock('@/lib/authz', () => ({
  getAdminUser: getAdminUserMock,
  hasPlatformPermission: hasPlatformPermissionMock,
  requireSystemAdminOrganisationAction: requireSystemAdminOrganisationActionMock,
}));
vi.mock('@/lib/db/client', () => ({ getDb: getDbMock }));

import { GET } from '@/app/api/billing/receipts/[id]/route';

const receiptId = '11111111-1111-4111-8111-111111111111';
const receipt = {
  id: receiptId,
  organisationId: '22222222-2222-4222-8222-222222222222',
  uploadedByAdminId: '33333333-3333-4333-8333-333333333333',
  contentType: 'image/png',
  contentBase64: Buffer.from('receipt-image').toString('base64'),
};

function installReceipt() {
  getDbMock.mockReturnValue({
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => [receipt] }),
      }),
    }),
  });
}

async function requestReceipt() {
  return GET(new Request(`https://example.test/api/billing/receipts/${receiptId}`), {
    params: Promise.resolve({ id: receiptId }),
  });
}

afterEach(() => vi.clearAllMocks());

describe('platform receipt evidence access', () => {
  it('allows an assigned Finance reviewer to open evidence uploaded by an organisation admin', async () => {
    installReceipt();
    getAdminUserMock.mockResolvedValue({ id: 'finance-admin', role: 'platform_staff' });
    hasPlatformPermissionMock.mockImplementation(async (_user, permission) => permission === 'platform.billing.finance_review');

    const response = await requestReceipt();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(hasPlatformPermissionMock).toHaveBeenCalledWith(expect.objectContaining({ role: 'platform_staff' }), 'platform.billing.finance_review');
  });

  it('does not expose evidence to platform staff without a billing permission', async () => {
    installReceipt();
    getAdminUserMock.mockResolvedValue({ id: 'other-staff', role: 'platform_staff' });
    hasPlatformPermissionMock.mockResolvedValue(false);

    const response = await requestReceipt();

    expect(response.status).toBe(404);
  });

  it('keeps organisation receipt access limited to the uploading System Admin', async () => {
    installReceipt();
    getAdminUserMock.mockResolvedValue({ id: 'different-org-admin', role: 'system_admin' });
    requireSystemAdminOrganisationActionMock.mockResolvedValue({ id: 'different-org-admin' });

    const response = await requestReceipt();

    expect(response.status).toBe(404);
  });
});
