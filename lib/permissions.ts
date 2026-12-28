export const ORGANISATION_PERMISSIONS = [
  'organisation.view',
  'organisation.update',
  'organisation.branding.manage',
  'organisation.accounts.view',
  'organisation.accounts.create_em',
  'organisation.accounts.create_aem',
  'organisation.accounts.manage',
  'organisation.elections.create',
  'organisation.payments.manage',
  'organisation.elections.view',
  'organisation.reports.view',
  'organisation.activity.view',
] as const;

export const ELECTION_PERMISSIONS = [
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
  'election.results.publish',
  'election.personnel.manage',
  'election.tie.resolve',
  'election.suggestions.manage',
  'election.attachments.manage',
] as const;

export type OrganisationPermission = (typeof ORGANISATION_PERMISSIONS)[number];
export type ElectionPermission = (typeof ELECTION_PERMISSIONS)[number];
export type AdminPermission = OrganisationPermission | ElectionPermission;

/** AEM grants are limited to scoped election work; identity, lifecycle, and publication grants stay protected. */
export const AEM_DELEGABLE_PERMISSIONS = [
  'election.register.view',
  'election.register.manage',
  'election.register.export',
  'election.register.correct',
  'election.eligibility.manage',
  'election.nominations.manage',
  'election.candidates.manage',
  'election.notifications.manage',
  'election.monitoring.view',
  'election.results.view',
  'election.suggestions.manage',
  'election.attachments.manage',
] as const satisfies readonly ElectionPermission[];

export const ELECTION_MEMBERSHIP_PERMISSION = {
  register_viewer: 'election.register.view',
  register_manager: 'election.register.manage',
  register_exporter: 'election.register.export',
  eligibility_manager: 'election.eligibility.manage',
  correction_officer: 'election.register.correct',
} as const;

export const ELECTION_MANAGER_DEFAULT_PERMISSIONS = [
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
  'election.monitoring.view',
  'election.results.view',
  'election.personnel.manage',
  'election.tie.resolve',
  'election.suggestions.manage',
  'election.attachments.manage',
] as const satisfies readonly ElectionPermission[];

export const ASSISTANT_ELECTION_MANAGER_DEFAULT_PERMISSIONS = [
  'election.view',
  'election.monitoring.view',
  'election.results.view',
] as const satisfies readonly ElectionPermission[];

export function isAemDelegablePermission(value: string): value is (typeof AEM_DELEGABLE_PERMISSIONS)[number] {
  return (AEM_DELEGABLE_PERMISSIONS as readonly string[]).includes(value);
}

export function isElectionPermission(value: string): value is ElectionPermission {
  return (ELECTION_PERMISSIONS as readonly string[]).includes(value);
}

/**
 * Permissions assignable to ordinary platform staff roles.
 * Administrator-only powers are deliberately excluded.
 */
export const PLATFORM_STAFF_PERMISSIONS = [
  'platform.billing.view',
  'platform.billing.finance_review',
  'platform.organisations.view',
  'platform.elections.view',
  'platform.support.manage',
] as const;

export type PlatformStaffPermission = (typeof PLATFORM_STAFF_PERMISSIONS)[number];
