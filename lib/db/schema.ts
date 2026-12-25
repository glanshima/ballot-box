import { sql } from 'drizzle-orm';
import {
  AnyPgColumn,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// All primary keys are random v4 UUIDs (gen_random_uuid()).

export const ADMIN_ROLES = ['super_admin', 'system_admin', 'election_manager', 'assistant_election_manager'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
export const ADMIN_ACCOUNT_STATUSES = ['invitation_pending', 'active', 'suspended', 'deactivated'] as const;
export type AdminAccountStatus = (typeof ADMIN_ACCOUNT_STATUSES)[number];
export const ASSIGNMENT_STATUSES = ['pending', 'active', 'suspended', 'revoked', 'expired'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

/** Admins (including super admins). The first super admin is seeded from env by scripts/bootstrap-admin.ts. */
export const admins = pgTable('admins', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ADMIN_ROLES })
    .notNull(),
  accountStatus: text('account_status', { enum: ADMIN_ACCOUNT_STATUSES }).notNull().default('invitation_pending'),
  /** Bumped on password change or role change; JWTs carrying an older value are rejected. */
  sessionVersion: integer('session_version').notNull().default(1),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('admins_role_check', sql`${t.role} IN ('super_admin','system_admin','election_manager','assistant_election_manager')`),
  check('admins_account_status_check', sql`${t.accountStatus} IN ('invitation_pending','active','suspended','deactivated')`),
]);

/** Tenant boundaries and organisation-level defaults. */
export const organisations = pgTable('organisations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  status: text('status', { enum: ['active', 'suspended', 'deactivated'] }).notNull().default('active'),
  contactEmail: text('contact_email'),
  contactPhone: text('contact_phone'),
  address: text('address'),
  logoUrl: text('logo_url'),
  secondaryLogoUrl: text('secondary_logo_url'),
  brandingMode: text('branding_mode', { enum: ['none', 'banner', 'logos', 'letterhead'] }).notNull().default('logos'),
  brandingLogoLayout: text('branding_logo_layout', { enum: ['left', 'right', 'both'] }).notNull().default('left'),
  brandingBannerUrl: text('branding_banner_url'),
  brandingBannerPath: text('branding_banner_path'),
  logoPath: text('logo_path'),
  secondaryLogoPath: text('secondary_logo_path'),
  brandingWebsite: text('branding_website'),
  settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
  createdBy: uuid('created_by').references(() => admins.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check('organisations_status_check', sql`${t.status} IN ('active','suspended','deactivated')`)]);

/** Optional departments belong to one organisation. Logo slots inherit independently unless explicitly overridden. */
export const departments = pgTable('departments', {
  id: uuid('id').primaryKey().defaultRandom(),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  primaryLogoMode: text('primary_logo_mode', { enum: ['inherit', 'custom', 'hidden'] }).notNull().default('inherit'),
  primaryLogoUrl: text('primary_logo_url'),
  primaryLogoPath: text('primary_logo_path'),
  secondaryLogoMode: text('secondary_logo_mode', { enum: ['inherit', 'custom', 'hidden'] }).notNull().default('inherit'),
  secondaryLogoUrl: text('secondary_logo_url'),
  secondaryLogoPath: text('secondary_logo_path'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique('departments_organisation_slug_uq').on(t.organisationId, t.slug),
  index('departments_organisation_idx').on(t.organisationId),
  check('departments_primary_logo_mode_check', sql`${t.primaryLogoMode} IN ('inherit','custom','hidden')`),
  check('departments_secondary_logo_mode_check', sql`${t.secondaryLogoMode} IN ('inherit','custom','hidden')`),
  check('departments_primary_custom_logo_check', sql`${t.primaryLogoMode} <> 'custom' OR ${t.primaryLogoUrl} IS NOT NULL`),
  check('departments_secondary_custom_logo_check', sql`${t.secondaryLogoMode} <> 'custom' OR ${t.secondaryLogoUrl} IS NOT NULL`),
]);

/** A user's scope within each organisation; account role remains separate. */
export const adminOrganisationAssignments = pgTable('admin_organisation_assignments', {
  adminId: uuid('admin_id').notNull().references(() => admins.id, { onDelete: 'cascade' }),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'restrict' }),
  status: text('status', { enum: ASSIGNMENT_STATUSES }).notNull().default('active'),
  assignedBy: uuid('assigned_by').references(() => admins.id, { onDelete: 'set null' }),
  effectiveAt: timestamp('effective_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.adminId, t.organisationId] }),
  index('admin_organisation_assignments_org_idx').on(t.organisationId, t.status),
  check('admin_org_assignment_status_check', sql`${t.status} IN ('pending','active','suspended','revoked','expired')`),
]);

/** Platform-wide defaults managed only by Super Admins. */
export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: uuid('updated_by').references(() => admins.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Single-use links for admin invites and password resets. Only the SHA-256 hash is stored. */
export const adminPasswordTokens = pgTable(
  'admin_password_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    purpose: text('purpose', { enum: ['reset', 'invite'] }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('admin_password_tokens_admin_idx').on(t.adminId)],
);

export const elections = pgTable('elections', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Null is reserved for legacy elections awaiting Super Admin organisation assignment. */
  organisationId: uuid('organisation_id').references(() => organisations.id, { onDelete: 'restrict' }),
  departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  description: text('description'),
  type: text('type', { enum: ['candidate', 'poll'] }).notNull(),
  electionKind: text('election_kind', { enum: ['real', 'demo'] }).notNull().default('real'),
  requireImages: boolean('require_images').notNull().default(false),
  opensAt: timestamp('opens_at', { withTimezone: true }).notNull(),
  closesAt: timestamp('closes_at', { withTimezone: true }).notNull(),
  timezone: text('timezone').notNull().default('Africa/Lagos'),
  status: text('status', { enum: ['draft', 'open', 'closed', 'published'] })
    .notNull()
    .default('draft'),
  resultsPublic: boolean('results_public').notNull().default(false),
  liveResults: boolean('live_results').notNull().default(false),
  // Nomination form (candidate elections only; only accepts submissions while status = 'draft')
  nominationsEnabled: boolean('nominations_enabled').notNull().default(false),
  nominationsCloseAt: timestamp('nominations_close_at', { withTimezone: true }),
  /** Contact required from candidates; either permits email, phone, or both. */
  nomineeContactRequirement: text('nominee_contact_requirement', { enum: ['email', 'phone', 'either'] }).notNull().default('email'),
  nominationPositions: text('nomination_positions').array().notNull().default([]),
  /** Number of available seats for each candidate position; immutable after launch. */
  positionSeats: jsonb('position_seats').$type<Record<string, number>>().notNull().default({}),
  requirePurchaseEvidence: boolean('require_purchase_evidence').notNull().default(false),
  nominationInstructions: text('nomination_instructions'),
  brandingMode: text('branding_mode', { enum: ['none', 'banner', 'logos', 'letterhead'] }).notNull().default('none'),
  brandingLogoLayout: text('branding_logo_layout', { enum: ['left', 'right', 'both'] }).notNull().default('left'),
  brandingBannerUrl: text('branding_banner_url'),
  brandingBannerPath: text('branding_banner_path'),
  brandingLeftLogoUrl: text('branding_left_logo_url'),
  brandingLeftLogoPath: text('branding_left_logo_path'),
  brandingRightLogoUrl: text('branding_right_logo_url'),
  brandingRightLogoPath: text('branding_right_logo_path'),
  brandingOrgName: text('branding_org_name'),
  brandingOrgAddress: text('branding_org_address'),
  brandingOrgPhone: text('branding_org_phone'),
  brandingOrgEmail: text('branding_org_email'),
  brandingOrgWebsite: text('branding_org_website'),
  // Member-nominated mode (opt-in per election; 'self' keeps the original form).
  nominationMode: text('nomination_mode', { enum: ['self', 'member'] })
    .notNull()
    .default('self'),
  minNominators: integer('min_nominators').notNull().default(2),
  maxNominators: integer('max_nominators').notNull().default(3),
  maxCandidatesPerNominator: integer('max_candidates_per_nominator'),
  consentHours: integer('consent_hours').notNull().default(72),
  maxOptionSuggestions: integer('max_option_suggestions').notNull().default(10),
  voterVerificationMethod: text('voter_verification_method', { enum: ['legacy', 'email', 'phone', 'membership_number'] }).notNull().default('legacy'),
  nominatorVerificationMethod: text('nominator_verification_method', { enum: ['legacy', 'email', 'phone', 'membership_number'] }).notNull().default('legacy'),
  contestantVerificationMethod: text('contestant_verification_method', { enum: ['legacy', 'email', 'phone', 'membership_number'] }).notNull().default('legacy'),
  membershipPhoneCheck: text('membership_phone_check', { enum: ['otp', 'match'] }).notNull().default('otp'),
  membershipNumberFormat: text('membership_number_format', { enum: ['numeric', 'alphanumeric'] }).notNull().default('alphanumeric'),
  membershipNumberMaxLength: integer('membership_number_max_length').notNull().default(32),
  sharedMembershipIdsEnabled: boolean('shared_membership_ids_enabled').notNull().default(false),
  sharedMembershipVerificationMode: text('shared_membership_verification_mode', { enum: ['strict', 'relaxed'] }).notNull().default('strict'),
  contestantEligibility: text('contestant_eligibility', { enum: ['legacy', 'members_only', 'members_or_external'] }).notNull().default('legacy'),
  // ---- v3: shared claim link, delivery channels, venue-only voting ----
  sharedVotingEnabled: boolean('shared_voting_enabled').notNull().default(false),
  /** Per-election public share categories; all remain disabled unless explicitly enabled. */
  sharingCategories: jsonb('sharing_categories').$type<Record<string, boolean>>().notNull().default({}),
  /** Allows voters to set their private PIN from the shared link before the voting window opens. */
  pinSetupBeforeOpen: boolean('pin_setup_before_open').notNull().default(false),
  voterPinPattern: text('voter_pin_pattern', { enum: ['numeric', 'alphanumeric'] }).notNull().default('numeric'),
  voterPinLength: integer('voter_pin_length').notNull().default(6),
  /** false = shared-link voters use access codes only (recommended for larger elections). */
  allowOtp: boolean('allow_otp').notNull().default(true),
  /** Ordered priority list, subset of email|sms|whatsapp. Only configured channels may be selected. */
  deliveryChannels: text('delivery_channels').array().notNull().default(sql`'{email}'::text[]`),
  blindCodeDelivery: boolean('blind_code_delivery').notNull().default(false),
  votingLocation: text('voting_location', { enum: ['anywhere', 'venue_only'] }).notNull().default('anywhere'),
  venueName: text('venue_name'),
  venueLat: doublePrecision('venue_lat'),
  venueLng: doublePrecision('venue_lng'),
  venueRadiusM: integer('venue_radius_m').default(150),
  requireGeofence: boolean('require_geofence').notNull().default(false),
  /** AES-256-GCM encrypted per-election secret that signs rotating QR passes. */
  venueSecretEnc: text('venue_secret_enc'),
  /** SHA-256 of the shared token (lookup) + AES-GCM encrypted raw token (re-display to super admin). */
  publicVoteTokenHash: text('public_vote_token_hash').unique(),
  publicVoteTokenEnc: text('public_vote_token_enc'),
  publicTokenVersion: integer('public_token_version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('elections_election_kind_check', sql`${t.electionKind} IN ('real','demo')`),
  check('elections_member_number_length_check', sql`${t.membershipNumberMaxLength} BETWEEN 1 AND 64`),
  check('elections_nomination_cap_check', sql`${t.maxCandidatesPerNominator} IS NULL OR ${t.maxCandidatesPerNominator} BETWEEN 1 AND 100`),
  check('elections_shared_membership_mode_check', sql`${t.sharedMembershipVerificationMode} IN ('strict','relaxed')`),
  check('elections_shared_membership_voter_verification_check', sql`NOT ${t.sharedMembershipIdsEnabled} OR ${t.voterVerificationMethod} = 'membership_number'`),
]);

/** Which delegated admins may manage which elections. */
export const electionAdmins = pgTable(
  'election_admins',
  {
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    assignedRole: text('assigned_role', { enum: ['election_manager', 'assistant_election_manager'] }),
    status: text('status', { enum: ASSIGNMENT_STATUSES }).notNull().default('active'),
    assignedBy: uuid('assigned_by').references(() => admins.id, { onDelete: 'set null' }),
    effectiveAt: timestamp('effective_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    /** v3 section 4.1: lets this manager generate/export access codes. Default off; auto-revoked at close/publish. */
    canDistributeAccessCodes: boolean('can_distribute_access_codes').notNull().default(false),
    grantedBy: uuid('granted_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.electionId, t.adminId] }),
    index('election_admins_admin_idx').on(t.adminId),
    check('election_admins_assigned_role_check', sql`${t.assignedRole} IS NULL OR ${t.assignedRole} IN ('election_manager','assistant_election_manager')`),
    check('election_admins_status_check', sql`${t.status} IN ('pending','active','suspended','revoked','expired')`),
  ],
);

export const options = pgTable(
  'options',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    description: text('description'),
    imageUrl: text('image_url'),
    imagePath: text('image_path'), // Blob pathname; used to detect shared/orphaned blobs
    position: text('position'),
    /** Admin-only (never shown to voters): used for the conflict-of-interest guard (4.2). */
    candidateEmail: text('candidate_email'),
    membershipRecordId: uuid('membership_record_id').references(() => membershipRecords.id, { onDelete: 'set null' }),
    candidateType: text('candidate_type', { enum: ['legacy', 'member', 'external'] }).notNull().default('legacy'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('options_election_idx').on(t.electionId)],
);

export const nominations = pgTable(
  'nominations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    fullName: text('full_name').notNull(),
    email: text('email'),
    membershipRecordId: uuid('membership_record_id').references(() => membershipRecords.id, { onDelete: 'set null' }),
    candidateType: text('candidate_type', { enum: ['legacy', 'member', 'external'] }).notNull().default('legacy'),
    eligibilityAccepted: boolean('eligibility_accepted').notNull().default(false),
    phone: text('phone'),
    position: text('position'),
    manifesto: text('manifesto'),
    photoUrl: text('photo_url').notNull(),
    photoPath: text('photo_path').notNull(),
    receiptUrl: text('receipt_url'), // evidence of nomination-form purchase (image or PDF)
    receiptPath: text('receipt_path'),
    receiptReference: text('receipt_reference'),
    status: text('status', { enum: ['pending', 'approved', 'rejected'] })
      .notNull()
      .default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by'),
    optionId: uuid('option_id').references(() => options.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('nominations_election_email_uq').on(t.electionId, t.email),
    uniqueIndex('nominations_election_phone_no_email_uq')
      .on(t.electionId, t.phone)
      .where(sql`${t.email} is null and ${t.phone} is not null`),
    index('nominations_election_idx').on(t.electionId),
  ],
);

export const voters = pgTable(
  'voters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    /** v3: email OR phone (CHECK below). Lower-cased. */
    email: text('email'),
    /** Normalised E.164. Two voters in one election cannot share a number. */
    phone: text('phone'),
    name: text('name'),
    membershipRecordId: uuid('membership_record_id').references(() => membershipRecords.id, { onDelete: 'set null' }),
    // SHA-256 hex of the raw token. The raw token is NEVER stored. Null until invited.
    tokenHash: text('token_hash').unique(),
    tokenExpiresAt: timestamp('token_expires_at', { withTimezone: true }),
    inviteStatus: text('invite_status', { enum: ['pending', 'sent', 'failed', 'exported'] })
      .notNull()
      .default('pending'),
    emailInvitationDelivered: boolean('email_invitation_delivered').notNull().default(false),
    hasVoted: boolean('has_voted').notNull().default(false),
    votedAt: timestamp('voted_at', { withTimezone: true }), // rounded to the day (ballot secrecy)
    /** `salt:scrypt-hash`. The raw code is shown once at generation and never stored. */
    accessCodeHash: text('access_code_hash'),
    accessCodeSetAt: timestamp('access_code_set_at', { withTimezone: true }),
    /** Voter-chosen, scrypt-hashed PIN. Never visible to election managers. */
    voterPinHash: text('voter_pin_hash'),
    voterPinSetAt: timestamp('voter_pin_set_at', { withTimezone: true }),
    codeFailedAttempts: integer('code_failed_attempts').notNull().default(0),
    codeLockedUntil: timestamp('code_locked_until', { withTimezone: true }),
    codeLockouts: integer('code_lockouts').notNull().default(0),
    deliveryStatus: text('delivery_status', { enum: ['none', 'queued', 'sent', 'failed', 'bounced'] })
      .notNull()
      .default('none'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('voters_election_email_uq').on(t.electionId, t.email).where(sql`${t.email} is not null`),
    uniqueIndex('voters_election_phone_uq').on(t.electionId, t.phone).where(sql`${t.phone} is not null`),
    uniqueIndex('voters_membership_record_uq').on(t.membershipRecordId).where(sql`${t.membershipRecordId} is not null`),
    check('voters_email_or_phone', sql`${t.email} is not null or ${t.phone} is not null`),
    index('voters_election_idx').on(t.electionId),
  ],
);

/**
 * BALLOT SECRECY: this table deliberately has NO voter_id and no reference of any
 * kind to `voters`. Ids are random UUIDs; `cast_bucket` is rounded to the hour.
 * `option_id` is NULL for an explicit abstention (position still recorded).
 */
export const ballots = pgTable(
  'ballots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    /** Null for the original election; set for a separately tallied runoff round. */
    runoffRoundId: uuid('runoff_round_id').references(() => runoffRounds.id, { onDelete: 'cascade' }),
    optionId: uuid('option_id').references(() => options.id, { onDelete: 'cascade' }),
    position: text('position'),
    castBucket: timestamp('cast_bucket', { withTimezone: true }),
  },
  (t) => [index('ballots_election_idx').on(t.electionId), index('ballots_runoff_round_idx').on(t.runoffRoundId)],
);

/** Auditable position tie-resolution lifecycle. Ballot rows never reference this record. */
export const tieResolutions = pgTable('tie_resolutions', {
  id: uuid('id').primaryKey().defaultRandom(),
  electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  position: text('position').notNull(),
  seats: integer('seats').notNull().default(1),
  status: text('status', { enum: ['pending', 'runoff', 'resolved', 'vacant', 'unresolved'] }).notNull().default('pending'),
  resolutionMethod: text('resolution_method', { enum: ['runoff', 'constitution', 'manual', 'vacant'] }),
  tiedOptionIds: jsonb('tied_option_ids').$type<string[]>().notNull(),
  fixedWinnerOptionIds: jsonb('fixed_winner_option_ids').$type<string[]>().notNull().default([]),
  winnerOptionIds: jsonb('winner_option_ids').$type<string[]>().notNull().default([]),
  reason: text('reason'),
  createdBy: text('created_by').notNull(),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  publishedBy: text('published_by'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('tie_resolutions_status_check', sql`${t.status} IN ('pending','runoff','resolved','vacant','unresolved')`),
  check('tie_resolutions_method_check', sql`${t.resolutionMethod} IS NULL OR ${t.resolutionMethod} IN ('runoff','constitution','manual','vacant')`),
  check('tie_resolutions_seats_check', sql`${t.seats} BETWEEN 1 AND 100`),
  index('tie_resolutions_election_idx').on(t.electionId),
  uniqueIndex('tie_resolutions_active_position_uq').on(t.electionId, t.position).where(sql`${t.status} IN ('pending','runoff')`),
]);

/** Separate runoff schedule and electorate policy for a tied position. */
export const runoffRounds = pgTable('runoff_rounds', {
  id: uuid('id').primaryKey().defaultRandom(),
  tieResolutionId: uuid('tie_resolution_id').notNull().references(() => tieResolutions.id, { onDelete: 'cascade' }),
  electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  roundNumber: integer('round_number').notNull(),
  eligibility: text('eligibility', { enum: ['original_nonvoters', 'all_voters'] }).notNull(),
  opensAt: timestamp('opens_at', { withTimezone: true }).notNull(),
  closesAt: timestamp('closes_at', { withTimezone: true }).notNull(),
  instructions: text('instructions'),
  eligibleVoterCount: integer('eligible_voter_count').notNull(),
  status: text('status', { enum: ['scheduled', 'open', 'closed', 'cancelled'] }).notNull().default('scheduled'),
  createdBy: text('created_by').notNull(),
  closedBy: text('closed_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('runoff_round_eligibility_check', sql`${t.eligibility} IN ('original_nonvoters','all_voters')`),
  check('runoff_round_status_check', sql`${t.status} IN ('scheduled','open','closed','cancelled')`),
  check('runoff_round_schedule_check', sql`${t.closesAt} > ${t.opensAt}`),
  check('runoff_round_count_check', sql`${t.eligibleVoterCount} > 0`),
  check('runoff_round_number_check', sql`${t.roundNumber} > 0`),
  unique('runoff_round_number_uq').on(t.tieResolutionId, t.roundNumber), index('runoff_round_election_idx').on(t.electionId),
]);

/** Frozen electorate and one-vote-per-round participation. No ballot foreign key points here. */
export const runoffParticipants = pgTable('runoff_participants', {
  runoffRoundId: uuid('runoff_round_id').notNull().references(() => runoffRounds.id, { onDelete: 'cascade' }),
  voterId: uuid('voter_id').notNull().references(() => voters.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  tokenEnc: text('token_enc').notNull(),
  hasVoted: boolean('has_voted').notNull().default(false),
  votedAt: timestamp('voted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.runoffRoundId, t.voterId] }), index('runoff_participants_token_idx').on(t.tokenHash)]);

export const auditLog = pgTable('audit_log', {
  id: uuid('id').primaryKey().defaultRandom(),
  actor: text('actor').notNull(),
  actorId: uuid('actor_id').references(() => admins.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  electionId: uuid('election_id'),
  organisationId: uuid('organisation_id').references(() => organisations.id, { onDelete: 'set null' }),
  targetType: text('target_type'),
  targetId: text('target_id'),
  meta: jsonb('meta').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});


/** Named platform prices; each plan still grants exactly one real-election entitlement. */
export const billingPlans = pgTable('billing_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description'),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(),
  status: text('status', { enum: ['draft', 'active', 'archived'] }).notNull().default('draft'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdByAdminId: uuid('created_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  updatedByAdminId: uuid('updated_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('billing_plans_name_check', sql`length(trim(${t.name})) BETWEEN 2 AND 100`),
  check('billing_plans_amount_check', sql`${t.amountMinor} > 0`),
  check('billing_plans_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
  check('billing_plans_status_check', sql`${t.status} IN ('draft', 'active', 'archived')`),
  index('billing_plans_status_sort_idx').on(t.status, t.sortOrder, t.createdAt),
]);

/** One immutable purchase request for one real-election entitlement. */
export const electionOrders = pgTable('election_orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'restrict' }),
  productDescription: text('product_description').notNull().default('One real-election entitlement'),
  planId: uuid('plan_id').references(() => billingPlans.id, { onDelete: 'set null' }),
  planNameSnapshot: text('plan_name_snapshot'),
  planDescriptionSnapshot: text('plan_description_snapshot'),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(),
  paymentMethod: text('payment_method', { enum: ['paystack', 'bank_transfer', 'cash'] }).notNull(),
  status: text('status', { enum: ['pending', 'paid', 'failed', 'cancelled', 'refunded'] }).notNull().default('pending'),
  createdByAdminId: uuid('created_by_admin_id').notNull().references(() => admins.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('election_orders_org_created_idx').on(t.organisationId, t.createdAt),
  check('election_orders_amount_positive_check', sql`${t.amountMinor} > 0`),
  check('election_orders_currency_check', sql`length(${t.currency}) = 3 AND ${t.currency} = upper(${t.currency})`),
]);

/** Provider-neutral payment attempts and manual payment verification records. */
export const paymentTransactions = pgTable('payment_transactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').notNull().references(() => electionOrders.id, { onDelete: 'restrict' }),
  provider: text('provider', { enum: ['paystack', 'bank_transfer', 'cash'] }).notNull(),
  providerReference: text('provider_reference').notNull(),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(),
  status: text('status', { enum: ['awaiting_payment', 'awaiting_verification', 'confirmed', 'rejected', 'refunded', 'partially_refunded'] }).notNull().default('awaiting_payment'),
  verificationMetadata: jsonb('verification_metadata').$type<Record<string, unknown>>().notNull().default({}),
  submittedByAdminId: uuid('submitted_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  verifiedByAdminId: uuid('verified_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('payment_transactions_provider_reference_uq').on(t.provider, t.providerReference),
  index('payment_transactions_order_idx').on(t.orderId, t.createdAt),
  check('payment_transactions_amount_positive_check', sql`${t.amountMinor} > 0`),
  check('payment_transactions_currency_check', sql`length(${t.currency}) = 3 AND ${t.currency} = upper(${t.currency})`),
]);

/** One row per paid, demo, promotional, or authorised manual entitlement. */
export const electionEntitlements = pgTable('election_entitlements', {
  id: uuid('id').primaryKey().defaultRandom(),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'restrict' }),
  source: text('source', { enum: ['purchase', 'demo', 'promotion', 'manual_grant'] }).notNull(),
  orderId: uuid('order_id').references(() => electionOrders.id, { onDelete: 'restrict' }),
  status: text('status', { enum: ['pending_payment', 'available', 'reserved', 'consumed', 'released', 'refund_pending', 'refunded'] }).notNull().default('pending_payment'),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  issuedByAdminId: uuid('issued_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('election_entitlements_order_uq').on(t.orderId),
  uniqueIndex('election_entitlements_one_demo_per_org_uq').on(t.organisationId).where(sql`${t.source} = 'demo'`),
  index('election_entitlements_org_status_idx').on(t.organisationId, t.status),
  check('election_entitlements_status_check', sql`${t.status} IN ('pending_payment','available','reserved','consumed','released','refund_pending','refunded')`),
  check('election_entitlements_source_order_check', sql`(${t.source} = 'purchase' AND ${t.orderId} IS NOT NULL) OR (${t.source} <> 'purchase' AND ${t.orderId} IS NULL)`),
]);


export const billingSettings = pgTable('billing_settings', {
  id: text('id').primaryKey(),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(),
  bankInstructions: text('bank_instructions'),
  cashInstructions: text('cash_instructions'),
  updatedByAdminId: uuid('updated_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check('billing_settings_amount_check', sql`${t.amountMinor} > 0`), check('billing_settings_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`)]);

export const billingRefunds = pgTable('billing_refunds', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').notNull().references(() => electionOrders.id, { onDelete: 'restrict' }),
  reference: text('reference').notNull().unique(),
  status: text('status', { enum: ['requested', 'processing', 'completed', 'failed'] }).notNull().default('requested'),
  reason: text('reason').notNull(),
  requestedByAdminId: uuid('requested_by_admin_id').notNull().references(() => admins.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('billing_refunds_active_order_uq').on(t.orderId).where(sql`${t.status} <> 'failed'`)]);

export const billingNotices = pgTable('billing_notices', {
  id: uuid('id').primaryKey().defaultRandom(),
  eventKey: text('event_key').notNull().unique(),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('billing_notices_pending_idx').on(t.sentAt, t.nextAttemptAt)]);

/** Immutable history of an entitlement's association with an election. */
export const electionEntitlementAssignments = pgTable('election_entitlement_assignments', {
  id: uuid('id').primaryKey().defaultRandom(),
  entitlementId: uuid('entitlement_id').notNull().references(() => electionEntitlements.id, { onDelete: 'restrict' }),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'restrict' }),
  electionId: uuid('election_id').references(() => elections.id, { onDelete: 'set null' }),
  electionIdSnapshot: uuid('election_id_snapshot').notNull(),
  electionTitleSnapshot: text('election_title_snapshot').notNull(),
  status: text('status', { enum: ['reserved', 'consumed', 'released'] }).notNull().default('reserved'),
  reservedAt: timestamp('reserved_at', { withTimezone: true }).notNull().defaultNow(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  releasedAt: timestamp('released_at', { withTimezone: true }),
  releaseReason: text('release_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('election_entitlement_assignments_election_uq').on(t.electionId),
  uniqueIndex('election_entitlement_assignments_active_entitlement_uq').on(t.entitlementId).where(sql`${t.status} IN ('reserved','consumed')`),
  index('election_entitlement_assignments_org_status_idx').on(t.organisationId, t.status),
]);

// ---------- Member nominations (nomination_mode = 'member') ----------

export const NOMINEE_STATUSES = [
  'collecting',
  'ready',
  'consent_sent',
  'accepted',
  'declined',
  'expired',
  'approved',
  'rejected',
] as const;

/** One-time codes proving a nominator's email is on the voter roll. Hashes only. */
export const memberOtps = pgTable(
  'member_otps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    emailHash: text('email_hash').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('member_otps_election_email_idx').on(t.electionId, t.emailHash)],
);

/** A person proposed for the ballot, plus consent and review state. */
export const nominees = pgTable(
  'nominees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    position: text('position'),
    fullName: text('full_name').notNull(),
    email: text('email'),
    membershipRecordId: uuid('membership_record_id').references(() => membershipRecords.id, { onDelete: 'set null' }),
    candidateType: text('candidate_type', { enum: ['legacy', 'member', 'external'] }).notNull().default('legacy'),
    eligibilityAccepted: boolean('eligibility_accepted').notNull().default(false),
    phone: text('phone'),
    status: text('status', { enum: NOMINEE_STATUSES }).notNull().default('collecting'),
    consentTokenHash: text('consent_token_hash').unique(),
    consentExpiresAt: timestamp('consent_expires_at', { withTimezone: true }),
    photoUrl: text('photo_url'),
    photoPath: text('photo_path'),
    bio: text('bio'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by'),
    optionId: uuid('option_id').references(() => options.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('nominees_election_position_email_uq').on(t.electionId, t.position, sql`lower(${t.email})`),
    // Poll suggestions have no position, and Postgres treats NULLs as distinct.
    uniqueIndex('nominees_election_email_poll_uq')
      .on(t.electionId, sql`lower(${t.email})`)
      .where(sql`${t.position} is null`),
    uniqueIndex('nominees_election_position_phone_uq')
      .on(t.electionId, t.position, t.phone)
      .where(sql`${t.position} is not null and ${t.email} is null and ${t.phone} is not null`),
    uniqueIndex('nominees_election_phone_poll_uq')
      .on(t.electionId, t.phone)
      .where(sql`${t.position} is null and ${t.email} is null and ${t.phone} is not null`),
    index('nominees_election_status_idx').on(t.electionId, t.status),
  ],
);

/** A verified member backing a nominee. `voter_id` is used only to dedupe. */
export const nominators = pgTable(
  'nominators',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    nomineeId: uuid('nominee_id')
      .notNull()
      .references(() => nominees.id, { onDelete: 'cascade' }),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    voterId: uuid('voter_id').references(() => voters.id, { onDelete: 'cascade' }),
    membershipRecordId: uuid('membership_record_id').references(() => membershipRecords.id, { onDelete: 'set null' }),
    nominatorName: text('nominator_name'),
    nominatorEmail: text('nominator_email'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('nominators_nominee_voter_uq').on(t.nomineeId, t.voterId),
    uniqueIndex('nominators_nominee_member_uq').on(t.nomineeId, t.membershipRecordId).where(sql`${t.membershipRecordId} is not null`),
    index('nominators_election_idx').on(t.electionId),
    check('nominators_identity_required', sql`${t.voterId} IS NOT NULL OR ${t.membershipRecordId} IS NOT NULL`),
  ],
);

/** Signatures and proof of membership. Base64 in Postgres: never publicly readable. */
export const nominationAttachments = pgTable(
  'nomination_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    nominatorId: uuid('nominator_id')
      .notNull()
      .references(() => nominators.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['membership_proof', 'signature'] }).notNull(),
    contentType: text('content_type').notNull(),
    dataBase64: text('data_base64').notNull(),
    size: integer('size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('nomination_attachments_nominator_idx').on(t.nominatorId)],
);

/** Poll items suggested by verified members; approved ones become options. */
export const optionSuggestions = pgTable(
  'option_suggestions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    suggestedByVoterId: uuid('suggested_by_voter_id').references(() => voters.id, { onDelete: 'set null' }),
    suggestedByMembershipRecordId: uuid('suggested_by_membership_record_id').references(() => membershipRecords.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    /** Lower-cased, whitespace-collapsed title used for duplicate detection. */
    normalizedTitle: text('normalized_title').notNull(),
    description: text('description'),
    imageUrl: text('image_url'),
    imagePath: text('image_path'),
    status: text('status', { enum: ['pending', 'approved', 'rejected'] }).notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by'),
    optionId: uuid('option_id').references(() => options.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('option_suggestions_election_title_uq').on(t.electionId, t.normalizedTitle),
    index('option_suggestions_election_status_idx').on(t.electionId, t.status),
  ],
);

/** Per-election register. Membership numbers are encrypted; a keyed digest supports lookup/uniqueness. */
export const membershipRecords = pgTable(
  'membership_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    membershipNumberEnc: text('membership_number_enc').notNull(),
    membershipNumberHash: text('membership_number_hash').notNull(),
    memberRole: text('member_role', { enum: ['member', 'spouse'] }).notNull().default('member'),
    spouseOfId: uuid('spouse_of_id').references((): AnyPgColumn => membershipRecords.id, { onDelete: 'restrict' }),
    relationshipStatus: text('relationship_status', { enum: ['none', 'pending', 'approved', 'rejected'] }).notNull().default('none'),
    fullName: text('full_name').notNull(),
    email: text('email'),
    phone: text('phone'),
    status: text('status', { enum: ['active', 'inactive', 'suspended'] }).notNull().default('active'),
    importSource: text('import_source', { enum: ['manual', 'csv'] }).notNull().default('manual'),
    createdBy: uuid('created_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('membership_records_election_number_role_uq').on(t.electionId, t.membershipNumberHash, t.memberRole),
    uniqueIndex('membership_records_spouse_parent_uq').on(t.spouseOfId).where(sql`${t.spouseOfId} is not null`),
    uniqueIndex('membership_records_election_email_uq').on(t.electionId, sql`lower(${t.email})`).where(sql`${t.email} is not null`),
    uniqueIndex('membership_records_election_phone_uq').on(t.electionId, t.phone).where(sql`${t.phone} is not null`),
    index('membership_records_election_name_idx').on(t.electionId, t.fullName),
    check('membership_records_name_check', sql`length(trim(${t.fullName})) > 0`),
    check('membership_records_relationship_check', sql`(${t.memberRole} = 'member' AND ${t.spouseOfId} IS NULL AND ${t.relationshipStatus} = 'none') OR (${t.memberRole} = 'spouse' AND ${t.spouseOfId} IS NOT NULL AND ${t.relationshipStatus} IN ('pending','approved','rejected'))`),
    check('membership_records_spouse_contacts_check', sql`${t.memberRole} <> 'spouse' OR (${t.email} IS NOT NULL AND ${t.phone} IS NOT NULL)`),
  ],
);

/** Strict-mode marriage evidence; encrypted at rest and available only through authorized admin routes. */
export const membershipRelationshipEvidence = pgTable('membership_relationship_evidence', {
  id: uuid('id').primaryKey().defaultRandom(),
  electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  spouseRecordId: uuid('spouse_record_id').notNull().references(() => membershipRecords.id, { onDelete: 'cascade' }),
  encryptedContent: text('encrypted_content').notNull(),
  contentType: text('content_type').notNull(),
  uploadedBy: uuid('uploaded_by').references(() => admins.id, { onDelete: 'set null' }),
  reviewStatus: text('review_status', { enum: ['pending', 'approved', 'rejected'] }).notNull().default('pending'),
  reviewedBy: uuid('reviewed_by').references(() => admins.id, { onDelete: 'set null' }),
  reviewNote: text('review_note'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('membership_relationship_evidence_scope_idx').on(t.electionId, t.spouseRecordId, t.createdAt),
  check('membership_relationship_evidence_type_check', sql`${t.contentType} IN ('image/jpeg','image/png','image/webp','application/pdf')`),
]);

/** Immutable register change history. Snapshot membership numbers are ciphertext, not plaintext. */
export const membershipRecordRevisions = pgTable(
  'membership_record_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    membershipRecordId: uuid('membership_record_id').notNull().references(() => membershipRecords.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => admins.id, { onDelete: 'set null' }),
    action: text('action', { enum: ['created', 'updated', 'status_changed', 'corrected'] }).notNull(),
    reason: text('reason'),
    beforeData: jsonb('before_data'),
    afterData: jsonb('after_data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('membership_revisions_record_idx').on(t.membershipRecordId, t.createdAt)],
);

export const ELECTION_MEMBERSHIP_ROLES = [
  'register_viewer',
  'register_manager',
  'register_exporter',
  'eligibility_manager',
  'correction_officer',
] as const;

/** Granular election-scoped roles, assigned by a super admin. */
export const electionMembershipRoles = pgTable(
  'election_membership_roles',
  {
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    adminId: uuid('admin_id').notNull().references(() => admins.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ELECTION_MEMBERSHIP_ROLES }).notNull(),
    assignedBy: uuid('assigned_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.electionId, t.adminId, t.role] }), index('election_membership_roles_admin_idx').on(t.adminId),
    check('election_membership_roles_role_check', sql`${t.role} IN ('register_viewer','register_manager','register_exporter','eligibility_manager','correction_officer')`)],
);

/** Current explicit AEM grants; changes are also written to election_personnel_events. */
export const electionPermissionGrants = pgTable('election_permission_grants', {
  electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  adminId: uuid('admin_id').notNull().references(() => admins.id, { onDelete: 'cascade' }),
  permission: text('permission').notNull(),
  grantedBy: uuid('granted_by').references(() => admins.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.electionId, t.adminId, t.permission] }),
  index('election_permission_grants_admin_idx').on(t.adminId, t.electionId),
  check('election_permission_grants_permission_check', sql`${t.permission} IN ('election.register.view','election.register.manage','election.register.export','election.register.correct','election.eligibility.manage','election.nominations.manage','election.candidates.manage','election.notifications.manage','election.monitoring.view','election.results.view','election.suggestions.manage','election.attachments.manage')`),
]);

/** Immutable personnel/permission history with identity snapshots for later account removal. */
export const electionPersonnelEvents = pgTable('election_personnel_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  electionId: uuid('election_id').references(() => elections.id, { onDelete: 'set null' }),
  organisationId: uuid('organisation_id').references(() => organisations.id, { onDelete: 'set null' }),
  subjectAdminId: uuid('subject_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  subjectEmail: text('subject_email').notNull(),
  subjectName: text('subject_name'),
  assignedRole: text('assigned_role'),
  actorAdminId: uuid('actor_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email').notNull(),
  eventType: text('event_type').notNull(),
  details: jsonb('details').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('election_personnel_events_election_idx').on(t.electionId, t.createdAt),
  index('election_personnel_events_subject_idx').on(t.subjectAdminId, t.createdAt),
  check('election_personnel_events_assigned_role_check', sql`${t.assignedRole} IS NULL OR ${t.assignedRole} IN ('super_admin','system_admin','election_manager','assistant_election_manager')`),
]);

/** Plain-language contestant criteria, reviewed by the assigned eligibility manager. */
export const eligibilityRules = pgTable(
  'eligibility_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    appliesTo: text('applies_to', { enum: ['all', 'members', 'external'] }).notNull().default('all'),
    required: boolean('required').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('eligibility_rules_election_idx').on(t.electionId, t.sortOrder)],
);

/** Hash-only code challenges for the optional phone OTP step. No voter/ballot relationship. */
export const membershipOtps = pgTable(
  'membership_otps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    membershipRecordId: uuid('membership_record_id').notNull().references(() => membershipRecords.id, { onDelete: 'cascade' }),
    participant: text('participant', { enum: ['voter', 'nominator', 'contestant'] }).notNull(),
    identifierHash: text('identifier_hash').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('membership_otps_scope_idx').on(t.electionId, t.membershipRecordId, t.participant),
    check('membership_otps_participant_check', sql`${t.participant} IN ('voter','nominator','contestant')`)],
);

// ---------- v3: shared claim link, outbox, venue ----------

/**
 * One-time codes for the shared claim link. BALLOT/VOTER SECRECY: deliberately NO voter reference;
 * the identifier is an HMAC. Rows are deleted on consume or expiry and purged within the hour.
 */
export const voteClaimOtps = pgTable(
  'vote_claim_otps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    identifierHash: text('identifier_hash').notNull(),
    channel: text('channel', { enum: ['email', 'sms', 'whatsapp'] }).notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('vote_claim_otps_election_identifier_idx').on(t.electionId, t.identifierHash)],
);

export const OUTBOX_TYPES = ['invitation', 'reminder', 'otp', 'access_code_notice', 'blind_code', 'schedule_update', 'election_launched', 'voting_closed', 'results_published'] as const;
export const OUTBOX_STATUSES = ['queued', 'sending', 'sent', 'failed', 'paused', 'expired'] as const;

/** Raw tokens, OTPs and access codes are generated at send time and never persisted here. */
export const messageOutbox = pgTable(
  'message_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    /** Null for OTP rows (they carry no voter reference). */
    voterId: uuid('voter_id').references(() => voters.id, { onDelete: 'cascade' }),
    channelsTried: text('channels_tried').array().notNull().default(sql`'{}'::text[]`),
    type: text('type', { enum: OUTBOX_TYPES }).notNull(),
    channel: text('channel', { enum: ['email', 'sms', 'whatsapp'] }).notNull(),
    toAddress: text('to_address').notNull(),
    subject: text('subject'),
    templateKey: text('template_key').notNull(),
    payload: jsonb('payload').notNull().default({}),
    status: text('status', { enum: OUTBOX_STATUSES }).notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    providerId: text('provider_id'),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
  },
  (t) => [index('message_outbox_status_scheduled_idx').on(t.status, t.scheduledFor), index('message_outbox_election_idx').on(t.electionId)],
);

/** Daily counters by DB date; the only record that OTPs were sent. */
export const messageDailyStats = pgTable(
  'message_daily_stats',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    day: date('day').notNull(),
    channel: text('channel', { enum: ['email', 'sms', 'whatsapp'] }).notNull(),
    sentCount: integer('sent_count').notNull().default(0),
    otpSentCount: integer('otp_sent_count').notNull().default(0),
  },
  (t) => [unique('message_daily_stats_day_channel_uq').on(t.day, t.channel)],
);

/** Manager-approved presence exception for one voter (venue_only elections). Ballots never reference it. */
export const presenceOverrides = pgTable('presence_overrides', {
  id: uuid('id').primaryKey().defaultRandom(),
  electionId: uuid('election_id')
    .notNull()
    .references(() => elections.id, { onDelete: 'cascade' }),
  voterId: uuid('voter_id')
    .notNull()
    .references(() => voters.id, { onDelete: 'cascade' }),
  grantedBy: uuid('granted_by').notNull(),
  reason: text('reason').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Admin = typeof admins.$inferSelect;
export type ElectionOrder = typeof electionOrders.$inferSelect;
export type PaymentTransaction = typeof paymentTransactions.$inferSelect;
export type ElectionEntitlement = typeof electionEntitlements.$inferSelect;
export type ElectionEntitlementAssignment = typeof electionEntitlementAssignments.$inferSelect;
export type Election = typeof elections.$inferSelect;
export type TieResolution = typeof tieResolutions.$inferSelect;
export type RunoffRound = typeof runoffRounds.$inferSelect;
export type Option = typeof options.$inferSelect;
export type Nomination = typeof nominations.$inferSelect;
export type Voter = typeof voters.$inferSelect;
export type MemberOtp = typeof memberOtps.$inferSelect;
export type Nominee = typeof nominees.$inferSelect;
export type NomineeStatus = (typeof NOMINEE_STATUSES)[number];
export type Nominator = typeof nominators.$inferSelect;
export type NominationAttachment = typeof nominationAttachments.$inferSelect;
export type OptionSuggestion = typeof optionSuggestions.$inferSelect;
export type MembershipRecord = typeof membershipRecords.$inferSelect;
export type ElectionMembershipRole = (typeof ELECTION_MEMBERSHIP_ROLES)[number];

export type OutboxRow = typeof messageOutbox.$inferSelect;
export type VoteClaimOtp = typeof voteClaimOtps.$inferSelect;

/** Private receipt images submitted for manual billing review. */

/** Independent reviewer decisions for manual payments; one reviewer may approve only once per payment. */
export const billingManualPaymentApprovals = pgTable('billing_manual_payment_approvals', {
  id: uuid('id').primaryKey().defaultRandom(),
  paymentId: uuid('payment_id').notNull().references(() => paymentTransactions.id, { onDelete: 'restrict' }),
  reviewerAdminId: uuid('reviewer_admin_id').notNull().references(() => admins.id, { onDelete: 'restrict' }),
  verifiedAmountMinor: integer('verified_amount_minor').notNull(),
  note: text('note').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique('billing_manual_payment_approvals_reviewer_uq').on(t.paymentId, t.reviewerAdminId),
  index('billing_manual_payment_approvals_payment_idx').on(t.paymentId, t.createdAt),
  check('billing_manual_payment_approvals_amount_check', sql`${t.verifiedAmountMinor} > 0`),
]);

/** Append-only evidence of mismatch, approval and rejection review actions. */
export const billingManualPaymentReviewEvents = pgTable('billing_manual_payment_review_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  paymentId: uuid('payment_id').notNull().references(() => paymentTransactions.id, { onDelete: 'restrict' }),
  actorAdminId: uuid('actor_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  eventType: text('event_type').notNull(),
  expectedAmountMinor: integer('expected_amount_minor').notNull(),
  submittedAmountMinor: integer('submitted_amount_minor').notNull(),
  verifiedAmountMinor: integer('verified_amount_minor'),
  note: text('note').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('billing_manual_payment_review_events_payment_idx').on(t.paymentId, t.createdAt),
  check('billing_manual_payment_review_events_type_check', sql`${t.eventType} IN ('amount_mismatch','approval_recorded','rejected')`),
]);

export const billingReceipts = pgTable('billing_receipts', {
  id: uuid('id').primaryKey().defaultRandom(),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'restrict' }),
  uploadedByAdminId: uuid('uploaded_by_admin_id').notNull().references(() => admins.id, { onDelete: 'restrict' }),
  orderId: uuid('order_id').references(() => electionOrders.id, { onDelete: 'restrict' }),
  reference: text('reference').notNull(),
  contentType: text('content_type').notNull(),
  contentBase64: text('content_base64').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('billing_receipts_order_uq').on(t.orderId),
  index('billing_receipts_org_created_idx').on(t.organisationId, t.createdAt),
]);
`),
  check('billing_plans_status_check', sql`${t.status} IN ('draft','active','archived')`),
  index('billing_plans_status_sort_idx').on(t.status, t.sortOrder, t.createdAt),
]);

/** One immutable purchase request for one real-election entitlement. */
export const electionOrders = pgTable('election_orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'restrict' }),
  productDescription: text('product_description').notNull().default('One real-election entitlement'),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(),
  paymentMethod: text('payment_method', { enum: ['paystack', 'bank_transfer', 'cash'] }).notNull(),
  status: text('status', { enum: ['pending', 'paid', 'failed', 'cancelled', 'refunded'] }).notNull().default('pending'),
  createdByAdminId: uuid('created_by_admin_id').notNull().references(() => admins.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('election_orders_org_created_idx').on(t.organisationId, t.createdAt),
  check('election_orders_amount_positive_check', sql`${t.amountMinor} > 0`),
  check('election_orders_currency_check', sql`length(${t.currency}) = 3 AND ${t.currency} = upper(${t.currency})`),
]);

/** Provider-neutral payment attempts and manual payment verification records. */
export const paymentTransactions = pgTable('payment_transactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').notNull().references(() => electionOrders.id, { onDelete: 'restrict' }),
  provider: text('provider', { enum: ['paystack', 'bank_transfer', 'cash'] }).notNull(),
  providerReference: text('provider_reference').notNull(),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(),
  status: text('status', { enum: ['awaiting_payment', 'awaiting_verification', 'confirmed', 'rejected', 'refunded', 'partially_refunded'] }).notNull().default('awaiting_payment'),
  verificationMetadata: jsonb('verification_metadata').$type<Record<string, unknown>>().notNull().default({}),
  submittedByAdminId: uuid('submitted_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  verifiedByAdminId: uuid('verified_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('payment_transactions_provider_reference_uq').on(t.provider, t.providerReference),
  index('payment_transactions_order_idx').on(t.orderId, t.createdAt),
  check('payment_transactions_amount_positive_check', sql`${t.amountMinor} > 0`),
  check('payment_transactions_currency_check', sql`length(${t.currency}) = 3 AND ${t.currency} = upper(${t.currency})`),
]);

/** One row per paid, demo, promotional, or authorised manual entitlement. */
export const electionEntitlements = pgTable('election_entitlements', {
  id: uuid('id').primaryKey().defaultRandom(),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'restrict' }),
  source: text('source', { enum: ['purchase', 'demo', 'promotion', 'manual_grant'] }).notNull(),
  orderId: uuid('order_id').references(() => electionOrders.id, { onDelete: 'restrict' }),
  status: text('status', { enum: ['pending_payment', 'available', 'reserved', 'consumed', 'released', 'refund_pending', 'refunded'] }).notNull().default('pending_payment'),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  issuedByAdminId: uuid('issued_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('election_entitlements_order_uq').on(t.orderId),
  uniqueIndex('election_entitlements_one_demo_per_org_uq').on(t.organisationId).where(sql`${t.source} = 'demo'`),
  index('election_entitlements_org_status_idx').on(t.organisationId, t.status),
  check('election_entitlements_status_check', sql`${t.status} IN ('pending_payment','available','reserved','consumed','released','refund_pending','refunded')`),
  check('election_entitlements_source_order_check', sql`(${t.source} = 'purchase' AND ${t.orderId} IS NOT NULL) OR (${t.source} <> 'purchase' AND ${t.orderId} IS NULL)`),
]);


export const billingSettings = pgTable('billing_settings', {
  id: text('id').primaryKey(),
  amountMinor: integer('amount_minor').notNull(),
  currency: text('currency').notNull(),
  bankInstructions: text('bank_instructions'),
  cashInstructions: text('cash_instructions'),
  updatedByAdminId: uuid('updated_by_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check('billing_settings_amount_check', sql`${t.amountMinor} > 0`), check('billing_settings_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`)]);

export const billingRefunds = pgTable('billing_refunds', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').notNull().references(() => electionOrders.id, { onDelete: 'restrict' }),
  reference: text('reference').notNull().unique(),
  status: text('status', { enum: ['requested', 'processing', 'completed', 'failed'] }).notNull().default('requested'),
  reason: text('reason').notNull(),
  requestedByAdminId: uuid('requested_by_admin_id').notNull().references(() => admins.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('billing_refunds_active_order_uq').on(t.orderId).where(sql`${t.status} <> 'failed'`)]);

export const billingNotices = pgTable('billing_notices', {
  id: uuid('id').primaryKey().defaultRandom(),
  eventKey: text('event_key').notNull().unique(),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('billing_notices_pending_idx').on(t.sentAt, t.nextAttemptAt)]);

/** Immutable history of an entitlement's association with an election. */
export const electionEntitlementAssignments = pgTable('election_entitlement_assignments', {
  id: uuid('id').primaryKey().defaultRandom(),
  entitlementId: uuid('entitlement_id').notNull().references(() => electionEntitlements.id, { onDelete: 'restrict' }),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'restrict' }),
  electionId: uuid('election_id').references(() => elections.id, { onDelete: 'set null' }),
  electionIdSnapshot: uuid('election_id_snapshot').notNull(),
  electionTitleSnapshot: text('election_title_snapshot').notNull(),
  status: text('status', { enum: ['reserved', 'consumed', 'released'] }).notNull().default('reserved'),
  reservedAt: timestamp('reserved_at', { withTimezone: true }).notNull().defaultNow(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  releasedAt: timestamp('released_at', { withTimezone: true }),
  releaseReason: text('release_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('election_entitlement_assignments_election_uq').on(t.electionId),
  uniqueIndex('election_entitlement_assignments_active_entitlement_uq').on(t.entitlementId).where(sql`${t.status} IN ('reserved','consumed')`),
  index('election_entitlement_assignments_org_status_idx').on(t.organisationId, t.status),
]);

// ---------- Member nominations (nomination_mode = 'member') ----------

export const NOMINEE_STATUSES = [
  'collecting',
  'ready',
  'consent_sent',
  'accepted',
  'declined',
  'expired',
  'approved',
  'rejected',
] as const;

/** One-time codes proving a nominator's email is on the voter roll. Hashes only. */
export const memberOtps = pgTable(
  'member_otps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    emailHash: text('email_hash').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('member_otps_election_email_idx').on(t.electionId, t.emailHash)],
);

/** A person proposed for the ballot, plus consent and review state. */
export const nominees = pgTable(
  'nominees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    position: text('position'),
    fullName: text('full_name').notNull(),
    email: text('email'),
    membershipRecordId: uuid('membership_record_id').references(() => membershipRecords.id, { onDelete: 'set null' }),
    candidateType: text('candidate_type', { enum: ['legacy', 'member', 'external'] }).notNull().default('legacy'),
    eligibilityAccepted: boolean('eligibility_accepted').notNull().default(false),
    phone: text('phone'),
    status: text('status', { enum: NOMINEE_STATUSES }).notNull().default('collecting'),
    consentTokenHash: text('consent_token_hash').unique(),
    consentExpiresAt: timestamp('consent_expires_at', { withTimezone: true }),
    photoUrl: text('photo_url'),
    photoPath: text('photo_path'),
    bio: text('bio'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by'),
    optionId: uuid('option_id').references(() => options.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('nominees_election_position_email_uq').on(t.electionId, t.position, sql`lower(${t.email})`),
    // Poll suggestions have no position, and Postgres treats NULLs as distinct.
    uniqueIndex('nominees_election_email_poll_uq')
      .on(t.electionId, sql`lower(${t.email})`)
      .where(sql`${t.position} is null`),
    uniqueIndex('nominees_election_position_phone_uq')
      .on(t.electionId, t.position, t.phone)
      .where(sql`${t.position} is not null and ${t.email} is null and ${t.phone} is not null`),
    uniqueIndex('nominees_election_phone_poll_uq')
      .on(t.electionId, t.phone)
      .where(sql`${t.position} is null and ${t.email} is null and ${t.phone} is not null`),
    index('nominees_election_status_idx').on(t.electionId, t.status),
  ],
);

/** A verified member backing a nominee. `voter_id` is used only to dedupe. */
export const nominators = pgTable(
  'nominators',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    nomineeId: uuid('nominee_id')
      .notNull()
      .references(() => nominees.id, { onDelete: 'cascade' }),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    voterId: uuid('voter_id').references(() => voters.id, { onDelete: 'cascade' }),
    membershipRecordId: uuid('membership_record_id').references(() => membershipRecords.id, { onDelete: 'set null' }),
    nominatorName: text('nominator_name'),
    nominatorEmail: text('nominator_email'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('nominators_nominee_voter_uq').on(t.nomineeId, t.voterId),
    uniqueIndex('nominators_nominee_member_uq').on(t.nomineeId, t.membershipRecordId).where(sql`${t.membershipRecordId} is not null`),
    index('nominators_election_idx').on(t.electionId),
    check('nominators_identity_required', sql`${t.voterId} IS NOT NULL OR ${t.membershipRecordId} IS NOT NULL`),
  ],
);

/** Signatures and proof of membership. Base64 in Postgres: never publicly readable. */
export const nominationAttachments = pgTable(
  'nomination_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    nominatorId: uuid('nominator_id')
      .notNull()
      .references(() => nominators.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['membership_proof', 'signature'] }).notNull(),
    contentType: text('content_type').notNull(),
    dataBase64: text('data_base64').notNull(),
    size: integer('size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('nomination_attachments_nominator_idx').on(t.nominatorId)],
);

/** Poll items suggested by verified members; approved ones become options. */
export const optionSuggestions = pgTable(
  'option_suggestions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    suggestedByVoterId: uuid('suggested_by_voter_id').references(() => voters.id, { onDelete: 'set null' }),
    suggestedByMembershipRecordId: uuid('suggested_by_membership_record_id').references(() => membershipRecords.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    /** Lower-cased, whitespace-collapsed title used for duplicate detection. */
    normalizedTitle: text('normalized_title').notNull(),
    description: text('description'),
    imageUrl: text('image_url'),
    imagePath: text('image_path'),
    status: text('status', { enum: ['pending', 'approved', 'rejected'] }).notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by'),
    optionId: uuid('option_id').references(() => options.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('option_suggestions_election_title_uq').on(t.electionId, t.normalizedTitle),
    index('option_suggestions_election_status_idx').on(t.electionId, t.status),
  ],
);

/** Per-election register. Membership numbers are encrypted; a keyed digest supports lookup/uniqueness. */
export const membershipRecords = pgTable(
  'membership_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    membershipNumberEnc: text('membership_number_enc').notNull(),
    membershipNumberHash: text('membership_number_hash').notNull(),
    memberRole: text('member_role', { enum: ['member', 'spouse'] }).notNull().default('member'),
    spouseOfId: uuid('spouse_of_id').references((): AnyPgColumn => membershipRecords.id, { onDelete: 'restrict' }),
    relationshipStatus: text('relationship_status', { enum: ['none', 'pending', 'approved', 'rejected'] }).notNull().default('none'),
    fullName: text('full_name').notNull(),
    email: text('email'),
    phone: text('phone'),
    status: text('status', { enum: ['active', 'inactive', 'suspended'] }).notNull().default('active'),
    importSource: text('import_source', { enum: ['manual', 'csv'] }).notNull().default('manual'),
    createdBy: uuid('created_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('membership_records_election_number_role_uq').on(t.electionId, t.membershipNumberHash, t.memberRole),
    uniqueIndex('membership_records_spouse_parent_uq').on(t.spouseOfId).where(sql`${t.spouseOfId} is not null`),
    uniqueIndex('membership_records_election_email_uq').on(t.electionId, sql`lower(${t.email})`).where(sql`${t.email} is not null`),
    uniqueIndex('membership_records_election_phone_uq').on(t.electionId, t.phone).where(sql`${t.phone} is not null`),
    index('membership_records_election_name_idx').on(t.electionId, t.fullName),
    check('membership_records_name_check', sql`length(trim(${t.fullName})) > 0`),
    check('membership_records_relationship_check', sql`(${t.memberRole} = 'member' AND ${t.spouseOfId} IS NULL AND ${t.relationshipStatus} = 'none') OR (${t.memberRole} = 'spouse' AND ${t.spouseOfId} IS NOT NULL AND ${t.relationshipStatus} IN ('pending','approved','rejected'))`),
    check('membership_records_spouse_contacts_check', sql`${t.memberRole} <> 'spouse' OR (${t.email} IS NOT NULL AND ${t.phone} IS NOT NULL)`),
  ],
);

/** Strict-mode marriage evidence; encrypted at rest and available only through authorized admin routes. */
export const membershipRelationshipEvidence = pgTable('membership_relationship_evidence', {
  id: uuid('id').primaryKey().defaultRandom(),
  electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  spouseRecordId: uuid('spouse_record_id').notNull().references(() => membershipRecords.id, { onDelete: 'cascade' }),
  encryptedContent: text('encrypted_content').notNull(),
  contentType: text('content_type').notNull(),
  uploadedBy: uuid('uploaded_by').references(() => admins.id, { onDelete: 'set null' }),
  reviewStatus: text('review_status', { enum: ['pending', 'approved', 'rejected'] }).notNull().default('pending'),
  reviewedBy: uuid('reviewed_by').references(() => admins.id, { onDelete: 'set null' }),
  reviewNote: text('review_note'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('membership_relationship_evidence_scope_idx').on(t.electionId, t.spouseRecordId, t.createdAt),
  check('membership_relationship_evidence_type_check', sql`${t.contentType} IN ('image/jpeg','image/png','image/webp','application/pdf')`),
]);

/** Immutable register change history. Snapshot membership numbers are ciphertext, not plaintext. */
export const membershipRecordRevisions = pgTable(
  'membership_record_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    membershipRecordId: uuid('membership_record_id').notNull().references(() => membershipRecords.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => admins.id, { onDelete: 'set null' }),
    action: text('action', { enum: ['created', 'updated', 'status_changed', 'corrected'] }).notNull(),
    reason: text('reason'),
    beforeData: jsonb('before_data'),
    afterData: jsonb('after_data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('membership_revisions_record_idx').on(t.membershipRecordId, t.createdAt)],
);

export const ELECTION_MEMBERSHIP_ROLES = [
  'register_viewer',
  'register_manager',
  'register_exporter',
  'eligibility_manager',
  'correction_officer',
] as const;

/** Granular election-scoped roles, assigned by a super admin. */
export const electionMembershipRoles = pgTable(
  'election_membership_roles',
  {
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    adminId: uuid('admin_id').notNull().references(() => admins.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ELECTION_MEMBERSHIP_ROLES }).notNull(),
    assignedBy: uuid('assigned_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.electionId, t.adminId, t.role] }), index('election_membership_roles_admin_idx').on(t.adminId),
    check('election_membership_roles_role_check', sql`${t.role} IN ('register_viewer','register_manager','register_exporter','eligibility_manager','correction_officer')`)],
);

/** Current explicit AEM grants; changes are also written to election_personnel_events. */
export const electionPermissionGrants = pgTable('election_permission_grants', {
  electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  adminId: uuid('admin_id').notNull().references(() => admins.id, { onDelete: 'cascade' }),
  permission: text('permission').notNull(),
  grantedBy: uuid('granted_by').references(() => admins.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.electionId, t.adminId, t.permission] }),
  index('election_permission_grants_admin_idx').on(t.adminId, t.electionId),
  check('election_permission_grants_permission_check', sql`${t.permission} IN ('election.register.view','election.register.manage','election.register.export','election.register.correct','election.eligibility.manage','election.nominations.manage','election.candidates.manage','election.notifications.manage','election.monitoring.view','election.results.view','election.suggestions.manage','election.attachments.manage')`),
]);

/** Immutable personnel/permission history with identity snapshots for later account removal. */
export const electionPersonnelEvents = pgTable('election_personnel_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  electionId: uuid('election_id').references(() => elections.id, { onDelete: 'set null' }),
  organisationId: uuid('organisation_id').references(() => organisations.id, { onDelete: 'set null' }),
  subjectAdminId: uuid('subject_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  subjectEmail: text('subject_email').notNull(),
  subjectName: text('subject_name'),
  assignedRole: text('assigned_role'),
  actorAdminId: uuid('actor_admin_id').references(() => admins.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email').notNull(),
  eventType: text('event_type').notNull(),
  details: jsonb('details').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('election_personnel_events_election_idx').on(t.electionId, t.createdAt),
  index('election_personnel_events_subject_idx').on(t.subjectAdminId, t.createdAt),
  check('election_personnel_events_assigned_role_check', sql`${t.assignedRole} IS NULL OR ${t.assignedRole} IN ('super_admin','system_admin','election_manager','assistant_election_manager')`),
]);

/** Plain-language contestant criteria, reviewed by the assigned eligibility manager. */
export const eligibilityRules = pgTable(
  'eligibility_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    appliesTo: text('applies_to', { enum: ['all', 'members', 'external'] }).notNull().default('all'),
    required: boolean('required').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('eligibility_rules_election_idx').on(t.electionId, t.sortOrder)],
);

/** Hash-only code challenges for the optional phone OTP step. No voter/ballot relationship. */
export const membershipOtps = pgTable(
  'membership_otps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
    membershipRecordId: uuid('membership_record_id').notNull().references(() => membershipRecords.id, { onDelete: 'cascade' }),
    participant: text('participant', { enum: ['voter', 'nominator', 'contestant'] }).notNull(),
    identifierHash: text('identifier_hash').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('membership_otps_scope_idx').on(t.electionId, t.membershipRecordId, t.participant),
    check('membership_otps_participant_check', sql`${t.participant} IN ('voter','nominator','contestant')`)],
);

// ---------- v3: shared claim link, outbox, venue ----------

/**
 * One-time codes for the shared claim link. BALLOT/VOTER SECRECY: deliberately NO voter reference;
 * the identifier is an HMAC. Rows are deleted on consume or expiry and purged within the hour.
 */
export const voteClaimOtps = pgTable(
  'vote_claim_otps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    identifierHash: text('identifier_hash').notNull(),
    channel: text('channel', { enum: ['email', 'sms', 'whatsapp'] }).notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('vote_claim_otps_election_identifier_idx').on(t.electionId, t.identifierHash)],
);

export const OUTBOX_TYPES = ['invitation', 'reminder', 'otp', 'access_code_notice', 'blind_code', 'schedule_update', 'election_launched', 'voting_closed', 'results_published'] as const;
export const OUTBOX_STATUSES = ['queued', 'sending', 'sent', 'failed', 'paused', 'expired'] as const;

/** Raw tokens, OTPs and access codes are generated at send time and never persisted here. */
export const messageOutbox = pgTable(
  'message_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    /** Null for OTP rows (they carry no voter reference). */
    voterId: uuid('voter_id').references(() => voters.id, { onDelete: 'cascade' }),
    channelsTried: text('channels_tried').array().notNull().default(sql`'{}'::text[]`),
    type: text('type', { enum: OUTBOX_TYPES }).notNull(),
    channel: text('channel', { enum: ['email', 'sms', 'whatsapp'] }).notNull(),
    toAddress: text('to_address').notNull(),
    subject: text('subject'),
    templateKey: text('template_key').notNull(),
    payload: jsonb('payload').notNull().default({}),
    status: text('status', { enum: OUTBOX_STATUSES }).notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    providerId: text('provider_id'),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
  },
  (t) => [index('message_outbox_status_scheduled_idx').on(t.status, t.scheduledFor), index('message_outbox_election_idx').on(t.electionId)],
);

/** Daily counters by DB date; the only record that OTPs were sent. */
export const messageDailyStats = pgTable(
  'message_daily_stats',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    day: date('day').notNull(),
    channel: text('channel', { enum: ['email', 'sms', 'whatsapp'] }).notNull(),
    sentCount: integer('sent_count').notNull().default(0),
    otpSentCount: integer('otp_sent_count').notNull().default(0),
  },
  (t) => [unique('message_daily_stats_day_channel_uq').on(t.day, t.channel)],
);

/** Manager-approved presence exception for one voter (venue_only elections). Ballots never reference it. */
export const presenceOverrides = pgTable('presence_overrides', {
  id: uuid('id').primaryKey().defaultRandom(),
  electionId: uuid('election_id')
    .notNull()
    .references(() => elections.id, { onDelete: 'cascade' }),
  voterId: uuid('voter_id')
    .notNull()
    .references(() => voters.id, { onDelete: 'cascade' }),
  grantedBy: uuid('granted_by').notNull(),
  reason: text('reason').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Admin = typeof admins.$inferSelect;
export type ElectionOrder = typeof electionOrders.$inferSelect;
export type PaymentTransaction = typeof paymentTransactions.$inferSelect;
export type ElectionEntitlement = typeof electionEntitlements.$inferSelect;
export type ElectionEntitlementAssignment = typeof electionEntitlementAssignments.$inferSelect;
export type Election = typeof elections.$inferSelect;
export type TieResolution = typeof tieResolutions.$inferSelect;
export type RunoffRound = typeof runoffRounds.$inferSelect;
export type Option = typeof options.$inferSelect;
export type Nomination = typeof nominations.$inferSelect;
export type Voter = typeof voters.$inferSelect;
export type MemberOtp = typeof memberOtps.$inferSelect;
export type Nominee = typeof nominees.$inferSelect;
export type NomineeStatus = (typeof NOMINEE_STATUSES)[number];
export type Nominator = typeof nominators.$inferSelect;
export type NominationAttachment = typeof nominationAttachments.$inferSelect;
export type OptionSuggestion = typeof optionSuggestions.$inferSelect;
export type MembershipRecord = typeof membershipRecords.$inferSelect;
export type ElectionMembershipRole = (typeof ELECTION_MEMBERSHIP_ROLES)[number];

export type OutboxRow = typeof messageOutbox.$inferSelect;
export type VoteClaimOtp = typeof voteClaimOtps.$inferSelect;

/** Private receipt images submitted for manual billing review. */
export const billingReceipts = pgTable('billing_receipts', {
  id: uuid('id').primaryKey().defaultRandom(),
  organisationId: uuid('organisation_id').notNull().references(() => organisations.id, { onDelete: 'restrict' }),
  uploadedByAdminId: uuid('uploaded_by_admin_id').notNull().references(() => admins.id, { onDelete: 'restrict' }),
  orderId: uuid('order_id').references(() => electionOrders.id, { onDelete: 'restrict' }),
  reference: text('reference').notNull(),
  contentType: text('content_type').notNull(),
  contentBase64: text('content_base64').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('billing_receipts_order_uq').on(t.orderId),
  index('billing_receipts_org_created_idx').on(t.organisationId, t.createdAt),
]);
