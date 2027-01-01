import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { auth } from '@/auth';
import { AppError } from './action-utils';
import { getDb } from './db/client';
import { getElection, isUuid } from './db/queries';
import {
  adminOrganisationAssignments,
  admins,
  electionAdmins,
  electionMembershipRoles,
  electionPermissionGrants,
  organisations,
  platformAdminRoleAssignments,
  platformRolePermissions,
  platformRoles,
  type AdminRole,
  type Election,
  type ElectionMembershipRole,
} from './db/schema';
import {
  ASSISTANT_ELECTION_MANAGER_DEFAULT_PERMISSIONS,
  ELECTION_MANAGER_DEFAULT_PERMISSIONS,
  ELECTION_MEMBERSHIP_PERMISSION,
  type ElectionPermission,
  type OrganisationPermission,
} from './permissions';

export type AdminUser = { id: string; email: string; name: string; role: AdminRole };

/**
 * Current admin, or null. The row is always re-read so deactivation, role changes,
 * and password changes take effect immediately (JWTs live up to 8h).
 */
export const getAdminUser = cache(async (): Promise<AdminUser | null> => {
  const session = await auth();
  const u = session?.user;
  if (!u?.id || !u.email) return null;
  const [row] = await getDb()
    .select({ isActive: admins.isActive, accountStatus: admins.accountStatus, role: admins.role, sessionVersion: admins.sessionVersion })
    .from(admins)
    .where(eq(admins.id, u.id))
    .limit(1);
  if (!row?.isActive || row.accountStatus !== 'active' || row.sessionVersion !== u.sessionVersion) return null;
  return { id: u.id, email: u.email, name: u.name ?? '', role: row.role };
});

export const isSuper = (u: AdminUser) => u.role === 'super_admin';

export type PlatformPermission =
  | 'platform.staff.manage'
  | 'platform.billing.view'
  | 'platform.billing.finance_review'
  | 'platform.billing.final_decision'
  | 'platform.billing.settings.manage'
  | 'platform.entitlements.manage'
  | 'platform.organisations.view'
  | 'platform.elections.view'
  | 'platform.support.manage';

export async function hasPlatformPermission(user: AdminUser, permission: PlatformPermission): Promise<boolean> {
  if (isSuper(user)) return true;
  if (user.role !== 'platform_staff') return false;
  const rows = await getDb().select({ permission: platformRolePermissions.permission })
    .from(platformAdminRoleAssignments)
    .innerJoin(platformRoles, eq(platformRoles.id, platformAdminRoleAssignments.roleId))
    .innerJoin(platformRolePermissions, eq(platformRolePermissions.roleId, platformAdminRoleAssignments.roleId))
    .where(and(eq(platformAdminRoleAssignments.adminId, user.id), eq(platformRoles.isActive, true)));
  return rows.some((row) => row.permission === permission);
}

export async function requirePlatformPermissionPage(permission: PlatformPermission): Promise<AdminUser> {
  const user = await requireAdminPage();
  if (!(await hasPlatformPermission(user, permission))) redirect('/admin/access-denied?reason=permission');
  return user;
}

export async function requirePlatformPermissionAction(permission: PlatformPermission): Promise<AdminUser> {
  const user = await requireAdminAction();
  if (!(await hasPlatformPermission(user, permission))) throw new AppError('You do not have permission to perform this platform action.');
  return user;
}


/**
 * The active organisation cookie is a UI context hint, never an access grant.
 * Every use is checked against current active assignments. A single assigned
 * organisation may be selected implicitly; multiple assignments require an
 * explicit, previously confirmed switch.
 */
async function hasActiveOrganisationContext(user: AdminUser, organisationId: string): Promise<boolean> {
  // Direct route/action unit tests may execute without Next's request store.
  // In that case there is no selected cookie, so the normal single-assignment
  // fallback remains safe; production requests still read the real cookie.
  let selected: string | undefined;
  try {
    selected = (await cookies()).get('ballotbox_active_organisation')?.value;
  } catch {
    selected = undefined;
  }
  const now = new Date();
  const assignments = await getDb().select({ organisationId: adminOrganisationAssignments.organisationId })
    .from(adminOrganisationAssignments).innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(
      eq(adminOrganisationAssignments.adminId, user.id),
      eq(adminOrganisationAssignments.status, 'active'),
      eq(organisations.status, 'active'),
      lte(adminOrganisationAssignments.effectiveAt, now),
      or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)),
    ));
  // A stale cookie must not lock an account out after its previous assignment
  // is revoked. Treat it as no selection; a sole current assignment is implicit.
  if (selected && assignments.some((item) => item.organisationId === selected)) {
    return selected === organisationId;
  }
  return assignments.length === 1 && assignments[0]?.organisationId === organisationId;
}

/** Election if the user has an active organisation or election assignment. */
export async function electionFor(user: AdminUser, electionId: string): Promise<Election | null> {
  if (!isUuid(electionId)) return null;
  const election = await getElection(electionId);
  if (!election) return null;
  if (isSuper(user)) return election;
  if (!election.organisationId || !(await hasActiveOrganisationContext(user, election.organisationId))) return null;
  const now = new Date();
  const orgAssignment = await getDb().select({ adminId: adminOrganisationAssignments.adminId, role: adminOrganisationAssignments.role, settings: organisations.settings })
    .from(adminOrganisationAssignments)
    .innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(
      eq(adminOrganisationAssignments.adminId, user.id),
      eq(adminOrganisationAssignments.organisationId, election.organisationId),
      eq(adminOrganisationAssignments.status, 'active'),
      eq(organisations.status, 'active'),
      lte(adminOrganisationAssignments.effectiveAt, now),
      or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)),
    )).limit(1);
  if (orgAssignment.length === 0) return null;
  const onboarding = (orgAssignment[0]?.settings as Record<string, unknown> | undefined)?.onboarding as Record<string, unknown> | undefined;
  if (onboarding?.stage === 'pre_payment' && onboarding.fullAccessEnabled === false) return null;
  const organisationRole = orgAssignment[0]?.role;
  if (!organisationRole) return null;
  if (organisationRole === 'system_admin') return election;
  if (organisationRole !== 'election_manager' && organisationRole !== 'assistant_election_manager') return null;
  const [link] = await getDb()
    .select({ id: electionAdmins.adminId })
    .from(electionAdmins)
    .where(and(
      eq(electionAdmins.electionId, electionId),
      eq(electionAdmins.adminId, user.id),
      eq(electionAdmins.assignedRole, organisationRole),
      eq(electionAdmins.status, 'active'),
      lte(electionAdmins.effectiveAt, now),
      or(isNull(electionAdmins.expiresAt), gt(electionAdmins.expiresAt, now)),
    ))
    .limit(1);
  return link ? election : null;
}

// ---- Pages (redirect / 404) ----
export async function requireAdminPage(): Promise<AdminUser> {
  const u = await getAdminUser();
  if (!u) redirect('/?expired=1');
  return u;
}
export async function requireSuperPage(): Promise<AdminUser> {
  const u = await requireAdminPage();
  if (!isSuper(u)) redirect('/admin');
  return u;
}
export const requireElectionPage = cache(async (electionId: string, permission: ElectionPermission = 'election.view') => {
  const user = await requireAdminPage();
  // Keep a genuine missing/invalid election as a 404, but explain valid
  // elections that the signed-in administrator is not assigned to.
  const existingElection = isUuid(electionId) ? await getElection(electionId) : null;
  if (!existingElection) notFound();
  const election = await electionFor(user, electionId);
  if (!election) redirect('/admin/access-denied?reason=assignment');
  if (!(await hasElectionPermission(user, election, permission))) {
    redirect(`/admin/access-denied?reason=permission&permission=${encodeURIComponent(permission)}`);
  }
  return { user, election };
});

// ---- Server actions / handlers (throw) ----
export async function requireAdminAction(): Promise<AdminUser> {
  const u = await getAdminUser();
  if (!u) throw new AppError('You are not signed in.');
  return u;
}
export async function requireSuperAction(): Promise<AdminUser> {
  const u = await requireAdminAction();
  if (!isSuper(u)) throw new AppError('Only the super admin can do this.');
  return u;
}
export async function requireElectionAction(electionId: string, permission: ElectionPermission = 'election.update') {
  const user = await requireAdminAction();
  const election = await electionFor(user, electionId);
  if (!election || !(await hasElectionPermission(user, election, permission))) throw new AppError('You do not have permission to access this election.');
  return { user, election };
}

/**
 * System Admins are the operational administrators of their assigned
 * organisation. They can manage its elections and personnel end-to-end;
 * platform-wide administration remains exclusive to Super Admins.
 */
const SYSTEM_ADMIN_ELECTION_PERMISSIONS: readonly ElectionPermission[] = [
  'election.view',
  'election.update',
  'election.setup.manage',
  'election.positions.manage',
  'election.candidates.manage',
  'election.nominations.manage',
  'election.register.view',
  'election.register.manage',
  'election.register.export',
  'election.register.correct',
  'election.eligibility.manage',
  'election.notifications.manage',
  'election.access_codes.distribute',
  'election.monitoring.view',
  'election.results.view',
  'election.personnel.manage',
  'election.tie.resolve',
  'election.suggestions.manage',
  'election.attachments.manage',
];

export async function hasElectionPermission(user: AdminUser, election: Election, permission: ElectionPermission): Promise<boolean> {
  if (isSuper(user)) return true;
  if (!election.organisationId || !(await electionFor(user, election.id))) return false;
  const organisationRole = await getOrganisationAdminRole(user, election.organisationId);
  if (!organisationRole) return false;
  if (organisationRole === 'system_admin') return SYSTEM_ADMIN_ELECTION_PERMISSIONS.includes(permission);
  if (permission === 'election.access_codes.distribute') {
    const [grant] = await getDb().select({ enabled: electionAdmins.canDistributeAccessCodes })
      .from(electionAdmins)
      .where(and(eq(electionAdmins.electionId, election.id), eq(electionAdmins.adminId, user.id), eq(electionAdmins.status, 'active')))
      .limit(1);
    return grant?.enabled === true;
  }
  if (organisationRole === 'election_manager' && ELECTION_MANAGER_DEFAULT_PERMISSIONS.includes(permission as (typeof ELECTION_MANAGER_DEFAULT_PERMISSIONS)[number])) return true;
  if (organisationRole === 'assistant_election_manager') {
    if (ASSISTANT_ELECTION_MANAGER_DEFAULT_PERMISSIONS.includes(permission as (typeof ASSISTANT_ELECTION_MANAGER_DEFAULT_PERMISSIONS)[number])) return true;
    const membershipRoles = await electionMembershipRoleList(user, election.id);
    if (membershipRoles.some((role) => ELECTION_MEMBERSHIP_PERMISSION[role] === permission)) return true;
    const [grant] = await getDb().select({ permission: electionPermissionGrants.permission })
      .from(electionPermissionGrants)
      .where(and(
        eq(electionPermissionGrants.electionId, election.id),
        eq(electionPermissionGrants.adminId, user.id),
        eq(electionPermissionGrants.permission, permission),
      )).limit(1);
    return !!grant;
  }
  return false;
}

export async function getOrganisationAdminRole(user: AdminUser, organisationId: string): Promise<'system_admin' | 'election_manager' | 'assistant_election_manager' | null> {
  if (isSuper(user)) return null;
  const now = new Date();
  const [assignment] = await getDb().select({ role: adminOrganisationAssignments.role })
    .from(adminOrganisationAssignments)
    .innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(
      eq(adminOrganisationAssignments.adminId, user.id),
      eq(adminOrganisationAssignments.organisationId, organisationId),
      eq(adminOrganisationAssignments.status, 'active'),
      eq(organisations.status, 'active'),
      lte(adminOrganisationAssignments.effectiveAt, now),
      or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)),
    )).limit(1);
  return assignment?.role ?? null;
}

export async function hasOrganisationPermission(user: AdminUser, organisationId: string, permission: OrganisationPermission): Promise<boolean> {
  if (isSuper(user)) return true;
  if (!(await hasActiveOrganisationContext(user, organisationId))) return false;
  const organisationRole = await getOrganisationAdminRole(user, organisationId);
  if (organisationRole !== 'system_admin' && !(organisationRole === 'election_manager' && permission === 'organisation.elections.create')) return false;
  const now = new Date();
  const [assignment] = await getDb().select({ adminId: adminOrganisationAssignments.adminId, settings: organisations.settings })
    .from(adminOrganisationAssignments)
    .innerJoin(organisations, eq(organisations.id, adminOrganisationAssignments.organisationId))
    .where(and(
      eq(adminOrganisationAssignments.adminId, user.id),
      eq(adminOrganisationAssignments.organisationId, organisationId),
      eq(adminOrganisationAssignments.status, 'active'),
      eq(organisations.status, 'active'),
      lte(adminOrganisationAssignments.effectiveAt, now),
      or(isNull(adminOrganisationAssignments.expiresAt), gt(adminOrganisationAssignments.expiresAt, now)),
    )).limit(1);
  if (!assignment) return false;
  const onboarding = (assignment.settings as Record<string, unknown> | undefined)?.onboarding as Record<string, unknown> | undefined;
  if (onboarding?.stage === 'pre_payment' && onboarding.fullAccessEnabled === false) {
    return permission === 'organisation.view' || permission === 'organisation.payments.manage';
  }
  return organisationRole === 'system_admin' || permission === 'organisation.elections.create';
}

export async function requireOrganisationAction(organisationId: string, permission: OrganisationPermission) {
  const user = await requireAdminAction();
  if (!(await hasOrganisationPermission(user, organisationId, permission))) throw new AppError('You do not have permission for this organisation.');
  return user;
}

/** Billing checkout is a customer action: Super Admin access never implies purchase authority. */
export async function requireSystemAdminOrganisationAction(organisationId: string, permission: OrganisationPermission) {
  const user = await requireAdminAction();
  if (await getOrganisationAdminRole(user, organisationId) !== 'system_admin') throw new AppError('Only an assigned System Admin can purchase an election entitlement.');
  if (!(await hasOrganisationPermission(user, organisationId, permission))) throw new AppError('You do not have permission for this organisation.');
  return user;
}

export async function electionMembershipRoleList(user: AdminUser, electionId: string): Promise<ElectionMembershipRole[]> {
  const allRoles: ElectionMembershipRole[] = ['register_viewer', 'register_manager', 'register_exporter', 'eligibility_manager', 'correction_officer'];
  if (isSuper(user)) return allRoles;
  const election = await getElection(electionId);
  if (!election?.organisationId) return [];
  const organisationRole = await getOrganisationAdminRole(user, election.organisationId);
  if (organisationRole === 'election_manager' || organisationRole === 'system_admin') return allRoles;
  if (organisationRole !== 'assistant_election_manager') return [];
  const [rows, grants] = await Promise.all([getDb()
    .select({ role: electionMembershipRoles.role })
    .from(electionMembershipRoles)
    .where(and(eq(electionMembershipRoles.electionId, electionId), eq(electionMembershipRoles.adminId, user.id))),
    getDb().select({ permission: electionPermissionGrants.permission }).from(electionPermissionGrants)
      .where(and(eq(electionPermissionGrants.electionId, electionId), eq(electionPermissionGrants.adminId, user.id))),
  ]);
  const permissionRoles = Object.entries(ELECTION_MEMBERSHIP_PERMISSION)
    .filter(([, permission]) => grants.some((grant) => grant.permission === permission))
    .map(([role]) => role as ElectionMembershipRole);
  return [...new Set([...rows.map((r) => r.role), ...permissionRoles])];
}

/** Election-scoped membership data is inaccessible until an explicit role is granted. */
export async function requireElectionMembershipRoleAction(
  electionId: string,
  accepted: readonly ElectionMembershipRole[],
) {
  const { user, election } = await requireElectionAction(electionId, 'election.view');
  const roles = await electionMembershipRoleList(user, electionId);
  if (!accepted.some((role) => roles.includes(role))) throw new AppError('You do not have permission for the membership register.');
  return { user, election, roles };
}
