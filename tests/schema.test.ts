import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { ballots, billingManualPaymentFinalDecisions, billingManualPaymentRecommendations, messageOutbox, organisationApplications, organisationApplicationEvents, voteClaimOtps, voters } from '@/lib/db/schema';

describe('ballot secrecy (schema)', () => {
  it('ballots has no reference to voters and no voter-like column', () => {
    const cfg = getTableConfig(ballots);
    const votersName = getTableConfig(voters).name;
    for (const fk of cfg.foreignKeys) {
      expect(getTableConfig(fk.reference().foreignTable).name).not.toBe(votersName);
    }
    const cols = cfg.columns.map((c) => c.name);
    expect(cols.filter((c) => /voter|token|email/i.test(c))).toEqual([]);
    expect(cols.sort()).toEqual(['cast_bucket', 'election_id', 'id', 'option_id', 'position', 'runoff_round_id']);
  });
  it('voters does not reference ballots either', () => {
    const ballotsName = getTableConfig(ballots).name;
    for (const fk of getTableConfig(voters).foreignKeys) {
      expect(getTableConfig(fk.reference().foreignTable).name).not.toBe(ballotsName);
    }
  });
  it('ballot ids are generated randomly in the database (uuid default), not sequential', () => {
    const id = getTableConfig(ballots).columns.find((c) => c.name === 'id')!;
    expect(id.columnType).toBe('PgUUID');
    expect(id.hasDefault).toBe(true);
  });

  it('v3: OTP rows carry no voter reference and the outbox never stores secrets', () => {
    expect(getTableConfig(voteClaimOtps).foreignKeys.map((fk) => getTableConfig(fk.reference().foreignTable).name)).toEqual(['elections']);
    const otpCols = getTableConfig(voteClaimOtps).columns.map((c) => c.name);
    expect(otpCols.filter((c) => /voter|email|phone/i.test(c))).toEqual([]);
    const outboxCols = getTableConfig(messageOutbox).columns.map((c) => c.name);
    expect(outboxCols.filter((c) => /token|code|otp|secret/i.test(c))).toEqual([]);
  });
});

describe('manual payment review integrity (schema)', () => {
  it('allows only one Finance recommendation per payment review round', () => {
    const cfg = getTableConfig(billingManualPaymentRecommendations);
    expect(cfg.uniqueConstraints.some((constraint) =>
      constraint.columns.map((column) => column.name).join(',') === 'payment_id,review_round'
    )).toBe(true);
    expect(cfg.checks.some((check) => check.name === 'billing_manual_payment_recommendations_review_round_positive')).toBe(true);
  });

  it('allows only one Administrator final decision per payment', () => {
    const cfg = getTableConfig(billingManualPaymentFinalDecisions);
    expect(cfg.uniqueConstraints.some((constraint) =>
      constraint.columns.map((column) => column.name).join(',') === 'payment_id'
    )).toBe(true);
  });

  it('binds the final decision to the exact Finance recommendation, payment and evidence receipt', () => {
    const cfg = getTableConfig(billingManualPaymentFinalDecisions);
    const linked = cfg.foreignKeys.some((fk) => {
      const reference = fk.reference();
      return reference.columns.map((column) => column.name).join(',') ===
        'recommendation_id,payment_id,evidence_receipt_id' &&
        reference.foreignColumns.map((column) => column.name).join(',') ===
        'id,payment_id,evidence_receipt_id';
    });
    expect(linked).toBe(true);
  });
});

describe('organisation application foundation', () => {
  it('stores application details and verification/access secrets only as hashes', () => {
    const cfg = getTableConfig(organisationApplications);
    const columns = cfg.columns.map((column) => column.name);
    expect(columns).toContain('verification_token_hash');
    expect(columns).toContain('applicant_access_token_hash');
    expect(columns).toContain('pending_official_email');
    expect(columns).toContain('email_correction_token_hash');
    expect(columns).toContain('email_correction_expires_at');
    expect(cfg.uniqueConstraints.some((constraint) => constraint.columns.map((column) => column.name).join(',') === 'email_correction_token_hash')).toBe(true);
    expect(cfg.checks.some((check) => check.name === 'organisation_applications_email_correction_state_check')).toBe(true);
    expect(columns).not.toContain('verification_token');
    expect(columns).not.toContain('applicant_access_token');
    expect(cfg.uniqueConstraints.some((constraint) => constraint.columns.map((column) => column.name).join(',') === 'reference')).toBe(true);
    expect(cfg.checks.some((check) => check.name === 'organisation_applications_status_check')).toBe(true);
  });

  it('keeps application history linked with restrictive deletion and no update/delete API columns', () => {
    const cfg = getTableConfig(organisationApplicationEvents);
    expect(cfg.columns.map((column) => column.name)).toEqual([
      'id', 'application_id', 'event_type', 'actor_type', 'actor_email', 'details', 'created_at',
    ]);
    const applicationFk = cfg.foreignKeys.find((fk) => fk.reference().foreignTable === organisationApplications);
    expect(applicationFk?.onDelete).toBe('restrict');
    expect(cfg.checks.some((check) => check.name === 'organisation_application_events_actor_type_check')).toBe(true);
  });
});
