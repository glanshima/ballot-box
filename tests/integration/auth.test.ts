/**
 * Integration tests for the admin auth model: single-use password tokens, the
 * last-super-admin guard, and session invalidation after a password/role change.
 * Same setup as vote.test.ts (TEST_DATABASE_URL + `npm run db:push`).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const { activeOrganisationCookie } = vi.hoisted(() => ({ activeOrganisationCookie: { value: undefined as string | undefined } }));

vi.mock('@/auth', () => ({ auth: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => name === 'ballotbox_active_organisation' && activeOrganisationCookie.value
      ? { value: activeOrganisationCookie.value }
      : undefined,
  })),
}));

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

let db: ReturnType<typeof import('@/lib/db/client').getDb>;
let s: typeof import('@/lib/db/schema');
let pt: typeof import('@/lib/password-tokens');
let g: typeof import('@/lib/admin-guards');
let t: typeof import('@/lib/tokens');
let az: typeof import('@/lib/authz');
let authMock: ReturnType<typeof vi.fn>;
let contextTokens: typeof import('@/lib/organisation-context-token');

const createdAdmins: string[] = [];
const createdOrganisations: string[] = [];
const createdElections: string[] = [];
/** Active super admins that existed before this file ran; parked and restored so counts are deterministic. */
const parkedSupers: string[] = [];

async function makeAdmin(opts: { role?: 'system_admin' | 'platform_staff' | 'super_admin'; isActive?: boolean } = {}) {
  const [row] = await db
    .insert(s.admins)
    .values({
      email: `t-${crypto.randomUUID()}@test.invalid`,
      name: 'Test admin',
      passwordHash: 'unusable-in-tests',
      role: opts.role ?? 'system_admin',
      accountStatus: 'active',
      isActive: opts.isActive ?? true,
    })
    .returning();
  createdAdmins.push(row!.id);
  return row!;
}

const asSession = (a: { id: string; email: string; name: string | null; role: string }, sessionVersion: number) => ({
  user: { id: a.id, email: a.email, name: a.name, role: a.role, sessionVersion },
});

d('admin auth (integration)', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = url!;
    db = (await import('@/lib/db/client')).getDb();
    s = await import('@/lib/db/schema');
    pt = await import('@/lib/password-tokens');
    g = await import('@/lib/admin-guards');
    t = await import('@/lib/tokens');
    az = await import('@/lib/authz');
    contextTokens = await import('@/lib/organisation-context-token');
    process.env.AUTH_SECRET = 'integration-test-secret-that-is-at-least-32-characters-long';
    authMock = (await import('@/auth')).auth as unknown as ReturnType<typeof vi.fn>;

    const existing = await db
      .select({ id: s.admins.id })
      .from(s.admins)
      .where(and(eq(s.admins.role, 'super_admin'), eq(s.admins.isActive, true)));
    parkedSupers.push(...existing.map((r) => r.id));
    if (parkedSupers.length) {
      await db.update(s.admins).set({ isActive: false }).where(inArray(s.admins.id, parkedSupers));
    }
  });

  afterAll(async () => {
    if (createdElections.length) await db.delete(s.elections).where(inArray(s.elections.id, createdElections));
    if (createdAdmins.length) await db.delete(s.adminOrganisationAssignments).where(inArray(s.adminOrganisationAssignments.adminId, createdAdmins));
    if (createdOrganisations.length) await db.delete(s.electionEntitlements).where(inArray(s.electionEntitlements.organisationId, createdOrganisations));
    if (createdOrganisations.length) await db.delete(s.organisations).where(inArray(s.organisations.id, createdOrganisations));
    // Admin identities referenced by immutable billing history must remain intact.
    // Deactivate test accounts instead of deleting their audit principals.
    if (createdAdmins.length) {
      await db.update(s.admins)
        .set({ isActive: false, accountStatus: 'deactivated' })
        .where(inArray(s.admins.id, createdAdmins));
    }
    if (parkedSupers.length) {
      await db.update(s.admins).set({ isActive: true }).where(inArray(s.admins.id, parkedSupers));
    }
  });

  describe('organisation-scoped administrator roles', () => {
    it('uses the assignment role for each organisation and never grants tenant access to platform staff', async () => {
      const admin = await makeAdmin({ role: 'system_admin' });
      const platformStaff = await makeAdmin({ role: 'platform_staff' });
      const [organisationA] = await db.insert(s.organisations).values({
        name: 'Role scope A', slug: `it-role-a-${crypto.randomUUID()}`, status: 'active',
      }).returning();
      const [organisationB] = await db.insert(s.organisations).values({
        name: 'Role scope B', slug: `it-role-b-${crypto.randomUUID()}`, status: 'active',
      }).returning();
      createdOrganisations.push(organisationA!.id, organisationB!.id);
      await db.insert(s.adminOrganisationAssignments).values([
        { adminId: admin.id, organisationId: organisationA!.id, role: 'system_admin', status: 'active' },
        { adminId: admin.id, organisationId: organisationB!.id, role: 'election_manager', status: 'active' },
        { adminId: platformStaff.id, organisationId: organisationA!.id, role: 'system_admin', status: 'active' },
      ]);

      const tenantUser = { id: admin.id, email: admin.email, name: admin.name, role: admin.role };
      const staffUser = { id: platformStaff.id, email: platformStaff.email, name: platformStaff.name, role: platformStaff.role };
      activeOrganisationCookie.value = contextTokens.signOrganisationContext(admin.id, organisationA!.id);
      expect(await az.getOrganisationAdminRole(tenantUser, organisationA!.id)).toBe('system_admin');
      expect(await az.getOrganisationAdminRole(tenantUser, organisationB!.id)).toBeNull();
      expect(await az.hasOrganisationPermission(tenantUser, organisationA!.id, 'organisation.accounts.manage')).toBe(true);
      activeOrganisationCookie.value = contextTokens.signOrganisationContext(admin.id, organisationB!.id);
      expect(await az.getOrganisationAdminRole(tenantUser, organisationA!.id)).toBeNull();
      expect(await az.getOrganisationAdminRole(tenantUser, organisationB!.id)).toBe('election_manager');
      expect(await az.hasOrganisationPermission(tenantUser, organisationB!.id, 'organisation.accounts.manage')).toBe(false);
      expect(await az.hasOrganisationPermission(tenantUser, organisationB!.id, 'organisation.elections.create')).toBe(true);
      const [election] = await db.insert(s.elections).values({
        organisationId: organisationB!.id, title: 'Organisation B election', type: 'poll',
        opensAt: new Date(Date.now() - 60_000), closesAt: new Date(Date.now() + 60_000),
      }).returning();
      createdElections.push(election!.id);
      expect(await az.electionFor(tenantUser, election!.id)).toBeNull();
      await db.insert(s.electionAdmins).values({
        electionId: election!.id, adminId: admin.id, assignedRole: 'assistant_election_manager',
      });
      expect(await az.electionFor(tenantUser, election!.id)).toBeNull();
      await db.update(s.electionAdmins).set({ assignedRole: 'election_manager' }).where(and(
        eq(s.electionAdmins.electionId, election!.id), eq(s.electionAdmins.adminId, admin.id),
      ));
      expect(await az.electionFor(tenantUser, election!.id)).not.toBeNull();
      expect(await az.getOrganisationAdminRole(staffUser, organisationA!.id)).toBeNull();
      expect(await az.hasOrganisationPermission(staffUser, organisationA!.id, 'organisation.accounts.manage')).toBe(false);
      activeOrganisationCookie.value = undefined;
    });

    it('ignores future and expired organisation assignments', async () => {
      const admin = await makeAdmin();
      const [futureOrganisation, expiredOrganisation] = await db.insert(s.organisations).values([
        { name: 'Future role scope', slug: `it-role-future-${crypto.randomUUID()}`, status: 'active' },
        { name: 'Expired role scope', slug: `it-role-expired-${crypto.randomUUID()}`, status: 'active' },
      ]).returning();
      createdOrganisations.push(futureOrganisation!.id, expiredOrganisation!.id);
      await db.insert(s.adminOrganisationAssignments).values([
        { adminId: admin.id, organisationId: futureOrganisation!.id, role: 'system_admin', status: 'active',
          effectiveAt: new Date(Date.now() + 60_000), expiresAt: new Date(Date.now() + 120_000) },
        { adminId: admin.id, organisationId: expiredOrganisation!.id, role: 'system_admin', status: 'active',
          effectiveAt: new Date(Date.now() - 120_000), expiresAt: new Date(Date.now() - 60_000) },
      ]);
      const user = { id: admin.id, email: admin.email, name: admin.name, role: admin.role };
      expect(await az.getOrganisationAdminRole(user, futureOrganisation!.id)).toBeNull();
      expect(await az.getOrganisationAdminRole(user, expiredOrganisation!.id)).toBeNull();
    });
  });

  describe('password tokens', () => {
    it('can be consumed exactly once', async () => {
      const a = await makeAdmin();
      const raw = await pt.issuePasswordToken(a.id, 'reset');
      expect(await pt.isPasswordTokenUsable(raw)).toBe(true);
      expect(await pt.consumePasswordToken(raw)).toMatchObject({ adminId: a.id, purpose: 'reset' });
      expect(await pt.isPasswordTokenUsable(raw)).toBe(false);
      expect(await pt.consumePasswordToken(raw)).toBeNull();
    });

    it('rejects an expired token without consuming it', async () => {
      const a = await makeAdmin();
      const raw = t.generateToken();
      await db.insert(s.adminPasswordTokens).values({
        adminId: a.id,
        tokenHash: t.hashToken(raw),
        purpose: 'reset',
        expiresAt: new Date(Date.now() - 1000),
      });
      expect(await pt.isPasswordTokenUsable(raw)).toBe(false);
      expect(await pt.consumePasswordToken(raw)).toBeNull();
      const [row] = await db
        .select({ usedAt: s.adminPasswordTokens.usedAt })
        .from(s.adminPasswordTokens)
        .where(eq(s.adminPasswordTokens.adminId, a.id));
      expect(row?.usedAt).toBeNull();
    });

    it('rejects unknown and malformed tokens', async () => {
      expect(await pt.consumePasswordToken(t.generateToken())).toBeNull();
      expect(await pt.consumePasswordToken('not-a-token')).toBeNull();
    });

    it('issuing a new token invalidates the previous unused one', async () => {
      const a = await makeAdmin();
      const first = await pt.issuePasswordToken(a.id, 'reset');
      const second = await pt.issuePasswordToken(a.id, 'invite');
      expect(await pt.consumePasswordToken(first)).toBeNull();
      expect(await pt.consumePasswordToken(second)).toMatchObject({ adminId: a.id, purpose: 'invite' });
    });
  });

  describe('last super admin guard', () => {
    it('only protects the final active super admin', async () => {
      const first = await makeAdmin({ role: 'super_admin' });
      expect(await g.isLastActiveSuperAdmin(first.id)).toBe(true);

      const second = await makeAdmin({ role: 'super_admin' });
      expect(await g.isLastActiveSuperAdmin(first.id)).toBe(false);
      expect(await g.isLastActiveSuperAdmin(second.id)).toBe(false);

      await db.update(s.admins).set({ isActive: false }).where(eq(s.admins.id, second.id));
      expect(await g.isLastActiveSuperAdmin(first.id)).toBe(true);
      // deactivating an already inactive super admin is not blocked
      expect(await g.isLastActiveSuperAdmin(second.id)).toBe(false);

      const plain = await makeAdmin();
      expect(await g.isLastActiveSuperAdmin(plain.id)).toBe(false);
      expect(await g.isLastActiveSuperAdmin(crypto.randomUUID())).toBe(false);
    });
  });

  describe('getAdminUser', () => {
    it('returns the database role, not the one baked into the session', async () => {
      const a = await makeAdmin();
      authMock.mockResolvedValue(asSession(a, a.sessionVersion));
      expect(await az.getAdminUser()).toMatchObject({ id: a.id, role: 'system_admin' });

      const [b] = await db
        .update(s.admins)
        .set({ role: 'super_admin', sessionVersion: a.sessionVersion + 1 })
        .where(eq(s.admins.id, a.id))
        .returning();
      // the old session carries a stale session_version, so it is rejected outright
      expect(await az.getAdminUser()).toBeNull();

      authMock.mockResolvedValue(asSession(b!, b!.sessionVersion));
      expect(await az.getAdminUser()).toMatchObject({ id: a.id, role: 'super_admin' });
    });

    it('rejects a stale session_version after a password change', async () => {
      const a = await makeAdmin();
      authMock.mockResolvedValue(asSession(a, a.sessionVersion));
      expect(await az.getAdminUser()).not.toBeNull();

      await db
        .update(s.admins)
        .set({ sessionVersion: a.sessionVersion + 1 })
        .where(eq(s.admins.id, a.id));
      expect(await az.getAdminUser()).toBeNull();
    });

    it('rejects deactivated admins and sessions without an id', async () => {
      const a = await makeAdmin();
      authMock.mockResolvedValue(asSession(a, a.sessionVersion));
      expect(await az.getAdminUser()).not.toBeNull();

      await db.update(s.admins).set({ isActive: false }).where(eq(s.admins.id, a.id));
      expect(await az.getAdminUser()).toBeNull();

      authMock.mockResolvedValue({ user: { email: a.email, role: 'system_admin', sessionVersion: 1 } });
      expect(await az.getAdminUser()).toBeNull();
    });
  });
});
