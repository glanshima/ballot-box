'use server';

import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { AppError, getStr, run, type ActionState } from '@/lib/action-utils';
import { hasPlatformPermission, requireAdminAction, requirePlatformPermissionAction, requireSuperAction, requireSystemAdminOrganisationAction } from '@/lib/authz';
import { logAudit } from '@/lib/audit';
import { getDb, rowsOf } from '@/lib/db/client';
import { billingPlans, billingSettings, billingRefunds, billingReceipts, organisations } from '@/lib/db/schema';

import { getBillingSettings } from '@/lib/payments/settings';

import { parseReceiptAmountToMinorUnits } from '@/lib/payments/pricing';

function amountToMinorUnits(value: string, currency: string): number {
  const amount = parseReceiptAmountToMinorUnits(value, currency);
  if (amount == null) {
    if ((/^(?:₦|NGN|N)\s*/i.test(value.trim()) || /\s*NGN$/i.test(value.trim())) && currency.toUpperCase() !== 'NGN') {
      throw new AppError('A Naira currency marker can only be used with an NGN billing plan.');
    }
    throw new AppError('Enter a valid receipt amount using the selected currency, for example 20,000.00.');
  }
  return amount;
}
import { queueBillingNotice } from '@/lib/payments/notices';
import { initiateFullRefund, fetchRefund } from '@/lib/payments/refunds';
import { completeBillingRefund, failBillingRefund } from '@/lib/payments/refund-reconciliation';

function refresh() { revalidatePath('/admin/billing'); }
function reason(fd: FormData) {
  const value = getStr(fd, 'reason') ?? '';
  if (value.length < 5 || value.length > 500) throw new AppError('Enter a reason between 5 and 500 characters.');
  return value;
}
function uuidField(fd: FormData, key: string) {
  const id = getStr(fd, key) ?? '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new AppError('Invalid record.');
  return id;
}
async function audit(actor: { id: string; email: string }, action: string, organisationId: string | null, targetId: string, meta: Record<string, unknown>) {
  await logAudit({ actor: actor.email, actorId: actor.id, action: 'billing.' + action, organisationId, targetType: 'billing', targetId, meta });
}

export async function saveBillingSettings(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const amountMinor = Number(getStr(fd, 'amountMinor'));
    const currency = (getStr(fd, 'currency') ?? '').toUpperCase();
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > 2147483647 || !/^[A-Z]{3}$/.test(currency)) throw new AppError('Enter a positive price in minor units and a three-letter currency.');
    const bankInstructions = getStr(fd, 'bankInstructions') ?? null;
    const cashInstructions = getStr(fd, 'cashInstructions') ?? null;
    if ((bankInstructions?.length ?? 0) > 1000 || (cashInstructions?.length ?? 0) > 1000) throw new AppError('Payment instructions must be at most 1000 characters.');
    await getDb().insert(billingSettings).values({ id: 'platform', amountMinor, currency, bankInstructions, cashInstructions, updatedByAdminId: actor.id })
      .onConflictDoUpdate({ target: billingSettings.id, set: { amountMinor, currency, bankInstructions, cashInstructions, updatedByAdminId: actor.id, updatedAt: new Date() } });
    await audit(actor, 'settings.update', null, 'platform', { amountMinor, currency });
    refresh();
    return 'Platform billing settings saved. Existing orders retain their original price.';
  });
}

export async function submitManualPayment(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const organisationId = uuidField(fd, 'organisationId');
    const actor = await requireSystemAdminOrganisationAction(organisationId, 'organisation.payments.manage');
    const method = getStr(fd, 'method');
    if (method !== 'bank_transfer' && method !== 'cash') throw new AppError('Choose a payment method.');
    const config = await getBillingSettings();
    if (!config || !(method === 'cash' ? config.cashInstructions : config.bankInstructions)) throw new AppError('This payment method is not configured.');
    const planId = uuidField(fd, 'planId');
    const [plan] = await getDb().select().from(billingPlans).where(eq(billingPlans.id, planId)).limit(1);
    if (!plan || plan.status !== 'active') throw new AppError('Choose an active billing plan.');
    const submittedAmountMinor = amountToMinorUnits(getStr(fd, 'amount') ?? '', plan.currency);
    const receiptId = uuidField(fd, 'receiptId');
    const reference = (getStr(fd, 'reference') ?? '').trim();
    if (reference.length < 3 || reference.length > 128 || [...reference].some((character) => { const code = character.charCodeAt(0); return code <= 0x1f || code === 0x7f; })) {
      throw new AppError('Enter the receipt or transaction reference exactly as printed (3–128 characters).');
    }
    const [receiptEvidence] = await getDb().select({
      extractedReference: billingReceipts.extractedReference,
      extractedAmount: billingReceipts.extractedAmount,
      extractedAmountRaw: billingReceipts.extractedAmountRaw,
      extractionStatus: billingReceipts.extractionStatus,
    }).from(billingReceipts).where(eq(billingReceipts.id, receiptId)).limit(1);
    const referenceSource = receiptEvidence?.extractedReference === reference ? 'ocr_confirmed' : 'manual';

    let extractedAmountMatches = false;
    const extractedAmountForComparison = receiptEvidence?.extractedAmountRaw ?? receiptEvidence?.extractedAmount;
    if (extractedAmountForComparison) {
      try {
        extractedAmountMatches = amountToMinorUnits(extractedAmountForComparison, plan.currency) === submittedAmountMinor;
      } catch {
        extractedAmountMatches = false;
      }
    }
    const id = randomUUID();
    const result = rowsOf<{ id: string }>(await getDb().execute(sql`
      WITH receipt AS MATERIALIZED (
        SELECT id FROM billing_receipts
        WHERE id = ${receiptId}::uuid AND organisation_id = ${organisationId}::uuid
          AND uploaded_by_admin_id = ${actor.id}::uuid AND order_id IS NULL FOR UPDATE
      ), o AS (
        INSERT INTO election_orders (id, organisation_id, plan_id, plan_name_snapshot, plan_description_snapshot,
          product_description, amount_minor, currency, payment_method, created_by_admin_id)
        SELECT ${id}::uuid, ${organisationId}::uuid, ${plan.id}::uuid, ${plan.name}, ${plan.description},
          COALESCE(NULLIF(${plan.description}, ''), ${plan.name}), ${plan.amountMinor}, ${plan.currency}, ${method}, ${actor.id}::uuid
        FROM receipt RETURNING id, amount_minor, currency
      ), p AS (
        INSERT INTO payment_transactions (order_id, provider, provider_reference, amount_minor, currency, status, submitted_by_admin_id)
        SELECT o.id, ${method}, ${reference}, ${submittedAmountMinor}, o.currency, 'awaiting_verification', ${actor.id}::uuid
        FROM o RETURNING id, order_id, amount_minor
      ), linked AS (
        UPDATE billing_receipts r SET order_id = p.order_id, reference = ${reference},
          reference_source = ${referenceSource},
          amount_source = ${extractedAmountMatches ? 'ocr_confirmed' : 'manual'}
        FROM p WHERE r.id = ${receiptId}::uuid RETURNING p.id AS payment_id
      ), mismatch AS (
        INSERT INTO billing_manual_payment_review_events (payment_id, actor_admin_id, event_type, expected_amount_minor,
          submitted_amount_minor, note)
        SELECT p.id, ${actor.id}::uuid, 'amount_mismatch', o.amount_minor, p.amount_minor,
          'Submitted receipt amount differs from the selected plan price.'
        FROM p JOIN o ON o.id = p.order_id WHERE p.amount_minor <> o.amount_minor
        RETURNING payment_id
      )
      SELECT payment_id AS id FROM linked
    `));
    if (!result.length) throw new AppError('Upload a receipt before submitting.');
    await audit(actor, 'manual.submit', organisationId, id, {
      method, referenceSource, amountSource: extractedAmountMatches ? 'ocr_confirmed' : 'manual',
      extractionStatus: receiptEvidence?.extractionStatus ?? 'unknown',
      expectedAmountMinor: plan.amountMinor, submittedAmountMinor,
      amountMatches: submittedAmountMinor === plan.amountMinor,
    });
    await queueBillingNotice(id, 'manual.submitted', 'Payment submitted', 'Your receipt has been submitted for review.');
    refresh();
    return submittedAmountMinor === plan.amountMinor
      ? 'Payment and receipt submitted for review.'
      : 'Payment submitted with an amount mismatch. It cannot be approved until the discrepancy is resolved.';
  });
}


/** Append a new receipt revision after Finance has requested more information. */
export async function resubmitManualPaymentEvidence(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const organisationId = uuidField(fd, 'organisationId');
    const orderId = uuidField(fd, 'orderId');
    const receiptId = uuidField(fd, 'receiptId');
    const actor = await requireSystemAdminOrganisationAction(organisationId, 'organisation.payments.manage');
    const reference = (getStr(fd, 'reference') ?? '').trim();
    if (reference.length < 3 || reference.length > 128 || [...reference].some((character) => { const code = character.charCodeAt(0); return code <= 0x1f || code === 0x7f; })) {
      throw new AppError('Enter the receipt or transaction reference exactly as printed (3–128 characters).');
    }
    const [target] = rowsOf<{ payment_id: string; amount_minor: number; currency: string; provider: string }>(await getDb().execute(sql`
      SELECT p.id AS payment_id, o.amount_minor, o.currency, p.provider
      FROM election_orders o JOIN payment_transactions p ON p.order_id = o.id
      WHERE o.id = ${orderId}::uuid AND o.organisation_id = ${organisationId}::uuid
        AND o.status = 'pending' AND p.status = 'awaiting_verification'
        AND p.provider IN ('bank_transfer','cash')
        AND EXISTS (
          SELECT 1 FROM billing_manual_payment_recommendations latest
          WHERE latest.payment_id = p.id AND latest.recommendation = 'more_information'
            AND latest.review_round = (SELECT max(r.review_round) FROM billing_manual_payment_recommendations r WHERE r.payment_id = p.id)
        )
      LIMIT 1
    `));
    if (!target) throw new AppError('This payment is not awaiting additional evidence. Refresh the page and try again.');
    const submittedAmountMinor = amountToMinorUnits(getStr(fd, 'amount') ?? '', target.currency);
    const [receiptEvidence] = await getDb().select({
      extractedReference: billingReceipts.extractedReference,
      extractedAmount: billingReceipts.extractedAmount,
      extractedAmountRaw: billingReceipts.extractedAmountRaw,
      extractionStatus: billingReceipts.extractionStatus,
    }).from(billingReceipts).where(eq(billingReceipts.id, receiptId)).limit(1);
    const referenceSource = receiptEvidence?.extractedReference === reference ? 'ocr_confirmed' : 'manual';
    let extractedAmountMatches = false;
    const extractedAmountForComparison = receiptEvidence?.extractedAmountRaw ?? receiptEvidence?.extractedAmount;
    if (extractedAmountForComparison) {
      try { extractedAmountMatches = amountToMinorUnits(extractedAmountForComparison, target.currency) === submittedAmountMinor; }
      catch { extractedAmountMatches = false; }
    }
    const linked = rowsOf<{ payment_id: string }>(await getDb().execute(sql`
      WITH locked AS MATERIALIZED (
        SELECT p.id AS payment_id, o.id AS order_id
        FROM election_orders o JOIN payment_transactions p ON p.order_id = o.id
        WHERE o.id = ${orderId}::uuid AND o.organisation_id = ${organisationId}::uuid
          AND o.status = 'pending' AND p.status = 'awaiting_verification'
          AND p.provider = ${target.provider}
          AND EXISTS (SELECT 1 FROM billing_manual_payment_recommendations latest
            WHERE latest.payment_id = p.id AND latest.recommendation = 'more_information'
              AND latest.review_round = (SELECT max(r.review_round) FROM billing_manual_payment_recommendations r WHERE r.payment_id = p.id))
        FOR UPDATE OF o, p
      ), receipt AS MATERIALIZED (
        SELECT r.id FROM billing_receipts r, locked
        WHERE r.id = ${receiptId}::uuid AND r.organisation_id = ${organisationId}::uuid
          AND r.uploaded_by_admin_id = ${actor.id}::uuid AND r.order_id IS NULL
        FOR UPDATE OF r
      ), updated_payment AS (
        UPDATE payment_transactions p SET amount_minor = ${submittedAmountMinor}, provider_reference = ${reference}, updated_at = now()
        FROM locked, receipt WHERE p.id = locked.payment_id RETURNING p.id, p.order_id
      ), linked_receipt AS (
        UPDATE billing_receipts r SET order_id = p.order_id, reference = ${reference},
          reference_source = ${referenceSource}, amount_source = ${extractedAmountMatches ? 'ocr_confirmed' : 'manual'}
        FROM updated_payment p, receipt WHERE r.id = receipt.id RETURNING p.id AS payment_id
      ), event AS (
        INSERT INTO billing_manual_payment_review_events (payment_id, actor_admin_id, event_type, expected_amount_minor, submitted_amount_minor, note)
        SELECT payment_id, ${actor.id}::uuid, 'evidence_resubmitted', ${target.amount_minor}, ${submittedAmountMinor}, 'Organisation submitted a new receipt and payment details after a request for more information.'
        FROM linked_receipt RETURNING payment_id
      ) SELECT payment_id FROM event
    `));
    if (!linked.length) throw new AppError('The receipt could not be attached. The request may have changed; refresh and try again.');
    await audit(actor, 'manual.evidence_resubmitted', organisationId, orderId, {
      receiptId, referenceSource, amountSource: extractedAmountMatches ? 'ocr_confirmed' : 'manual',
      extractionStatus: receiptEvidence?.extractionStatus ?? 'unknown', submittedAmountMinor,
      expectedAmountMinor: target.amount_minor, amountMatches: submittedAmountMinor === target.amount_minor,
    });
    await queueBillingNotice(orderId, `manual.evidence_resubmitted:${receiptId}`, 'Additional payment evidence submitted', 'Your updated receipt and payment details have been submitted for Finance review.');
    refresh();
    return submittedAmountMinor === target.amount_minor
      ? 'Updated receipt and payment details submitted. The payment remains Awaiting Verification.'
      : 'Updated evidence submitted with an amount mismatch. The payment remains Awaiting Verification.';
  });
}

/**
 * Legacy single-stage review endpoint is intentionally disabled. Manual
 * payments now require a Finance recommendation followed by Administrator's
 * final decision. Keeping this exported stub prevents stale clients from
 * bypassing the staged workflow.
 */
export async function reviewManualPayment(_prev: ActionState, _fd: FormData) {
  return run(async () => {
    await requireAdminAction();
    throw new AppError('The old payment review flow is disabled. Use the Finance recommendation and Administrator final-decision stages.');
  });
}

export async function recommendManualPayment(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requirePlatformPermissionAction('platform.billing.finance_review');
    // The Administrator is the final decision-maker and must not act as the
    // Finance reviewer, even though Super Admin bypasses permission lookups.
    if (actor.role !== 'platform_staff') {
      throw new AppError('Only assigned platform Finance staff can record a Finance recommendation.');
    }
    const orderId = uuidField(fd, 'orderId');
    const recommendation = getStr(fd, 'recommendation');
    if (!['verified', 'rejected', 'more_information'].includes(recommendation ?? '')) throw new AppError('Choose a Finance recommendation.');
    const note = reason(fd);
    const db = getDb();
    const [target] = rowsOf<{ payment_id: string; organisation_id: string; amount_minor: number; currency: string; submitted_amount_minor: number; receipt_id: string; review_round: number }>(await db.execute(sql`
      SELECT p.id AS payment_id, o.organisation_id, o.amount_minor, o.currency,
        p.amount_minor AS submitted_amount_minor, evidence.id AS receipt_id,
        COALESCE(prior.review_round, 0) + 1 AS review_round
      FROM election_orders o
      JOIN payment_transactions p ON p.order_id = o.id
      JOIN LATERAL (
        SELECT br.id FROM billing_receipts br
        WHERE br.order_id = o.id AND br.reference = p.provider_reference
        ORDER BY br.created_at DESC, br.id DESC LIMIT 1
      ) evidence ON true
      LEFT JOIN LATERAL (
        SELECT r.review_round, r.recommendation, r.evidence_receipt_id
        FROM billing_manual_payment_recommendations r
        WHERE r.payment_id = p.id ORDER BY r.review_round DESC LIMIT 1
      ) prior ON true
      WHERE o.id = ${orderId}::uuid AND o.status = 'pending'
        AND p.currency = o.currency AND p.provider IN ('bank_transfer','cash')
        AND p.status = 'awaiting_verification'
        AND p.submitted_by_admin_id IS DISTINCT FROM ${actor.id}::uuid
        AND (prior.recommendation IS NULL OR (prior.recommendation = 'more_information' AND evidence.id <> prior.evidence_receipt_id))
        AND NOT EXISTS (SELECT 1 FROM billing_manual_payment_final_decisions d WHERE d.payment_id = p.id)
      LIMIT 1
    `));
    if (!target) throw new AppError('This payment is no longer awaiting Finance review.', { code: 'BILL_FINANCE_REVIEW_STALE' });
    let verifiedAmountMinor: number | null = null;
    if (recommendation === 'verified') {
      verifiedAmountMinor = amountToMinorUnits(getStr(fd, 'verifiedAmount') ?? '', target.currency);
      if (verifiedAmountMinor !== target.amount_minor || target.submitted_amount_minor !== target.amount_minor) {
        await db.execute(sql`
          INSERT INTO billing_manual_payment_review_events (payment_id, actor_admin_id, event_type,
            expected_amount_minor, submitted_amount_minor, verified_amount_minor, note)
          VALUES (${target.payment_id}::uuid, ${actor.id}::uuid, 'amount_mismatch',
            ${target.amount_minor}, ${target.submitted_amount_minor}, ${verifiedAmountMinor}, ${note})
        `);
        await audit(actor, 'manual.finance_amount_mismatch', target.organisation_id, orderId, {
          expectedAmountMinor: target.amount_minor, submittedAmountMinor: target.submitted_amount_minor,
          verifiedAmountMinor, note,
        });
        throw new AppError('The submitted and independently verified amounts must both exactly match the election price. No entitlement was issued.', { code: 'BILL_AMOUNT_MISMATCH' });
      }
    }
    const inserted = rowsOf<{ payment_id: string }>(await db.execute(sql`
      WITH locked AS MATERIALIZED (
        SELECT p.id FROM payment_transactions p
        JOIN election_orders o ON o.id = p.order_id
        JOIN billing_receipts current_evidence
          ON current_evidence.id = ${target.receipt_id}::uuid
          AND current_evidence.order_id = o.id
          AND current_evidence.reference = p.provider_reference
        WHERE p.id = ${target.payment_id}::uuid AND p.status = 'awaiting_verification'
          AND o.status = 'pending' AND p.submitted_by_admin_id IS DISTINCT FROM ${actor.id}::uuid
          AND current_evidence.id = (
            SELECT br.id FROM billing_receipts br
            WHERE br.order_id = o.id AND br.reference = p.provider_reference
            ORDER BY br.created_at DESC, br.id DESC LIMIT 1
          )
          AND ${target.review_round} = (
            SELECT COALESCE(MAX(r.review_round), 0) + 1
            FROM billing_manual_payment_recommendations r WHERE r.payment_id = p.id
          )
          AND (
            ${target.review_round} = 1
            OR EXISTS (
              SELECT 1 FROM billing_manual_payment_recommendations prior
              WHERE prior.payment_id = p.id
                AND prior.review_round = ${target.review_round} - 1
                AND prior.recommendation = 'more_information'
                AND prior.evidence_receipt_id <> current_evidence.id
            )
          )
          AND NOT EXISTS (SELECT 1 FROM billing_manual_payment_final_decisions d WHERE d.payment_id = p.id)
        FOR UPDATE OF p, o
      )
      INSERT INTO billing_manual_payment_recommendations
        (payment_id, reviewer_admin_id, review_round, evidence_receipt_id, recommendation, verified_amount_minor, note)
      SELECT locked.id, ${actor.id}::uuid, ${target.review_round}, ${target.receipt_id}::uuid,
        ${recommendation}, ${verifiedAmountMinor}, ${note}
      FROM locked
      ON CONFLICT (payment_id, review_round) DO NOTHING
      RETURNING payment_id
    `));
    if (!inserted.length) throw new AppError('The payment is no longer awaiting Finance review.', { code: 'BILL_FINANCE_REVIEW_STALE' });
    await audit(actor, 'manual.finance_recommendation', target.organisation_id, orderId, {
      recommendation, reviewRound: target.review_round, evidenceReceiptId: target.receipt_id, verifiedAmountMinor, note,
    });
    refresh();
    return recommendation === 'verified'
      ? 'Finance recommendation recorded. The payment is now ready for the Administrator’s final decision.'
      : recommendation === 'rejected'
        ? 'Finance recommends rejection. The payment remains Awaiting Verification until the Administrator makes the final decision.'
        : 'More information is required. The organisation can submit an updated receipt or payment details before Finance reviews it again.';
  });
}

export async function decideManualPayment(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requirePlatformPermissionAction('platform.billing.final_decision');
    if (actor.role !== 'super_admin') throw new AppError('Only the Administrator can make the final payment decision.');
    const orderId = uuidField(fd, 'orderId');
    const decision = getStr(fd, 'decision');
    if (decision !== 'approve' && decision !== 'reject') throw new AppError('Choose a final decision.');
    const note = reason(fd);
    const db = getDb();
    const [target] = rowsOf<{ payment_id: string; organisation_id: string; amount_minor: number; currency: string; submitted_amount_minor: number; recommendation: string; finance_amount_minor: number | null; recommendation_id: string; evidence_receipt_id: string; review_round: number }>(await db.execute(sql`
      SELECT p.id AS payment_id, o.organisation_id, o.amount_minor, o.currency,
        p.amount_minor AS submitted_amount_minor, r.recommendation,
        r.verified_amount_minor AS finance_amount_minor, r.id AS recommendation_id,
        r.evidence_receipt_id, r.review_round
      FROM election_orders o
      JOIN payment_transactions p ON p.order_id = o.id
      JOIN LATERAL (
        SELECT br.id FROM billing_receipts br
        WHERE br.order_id = o.id AND br.reference = p.provider_reference
        ORDER BY br.created_at DESC, br.id DESC LIMIT 1
      ) evidence ON true
      JOIN LATERAL (
        SELECT latest.id, latest.recommendation, latest.verified_amount_minor,
          latest.evidence_receipt_id, latest.review_round
        FROM billing_manual_payment_recommendations latest
        WHERE latest.payment_id = p.id ORDER BY latest.review_round DESC LIMIT 1
      ) r ON r.evidence_receipt_id = evidence.id
      WHERE o.id = ${orderId}::uuid AND o.status = 'pending'
        AND p.currency = o.currency AND p.provider IN ('bank_transfer','cash')
        AND p.status = 'awaiting_verification'
        AND p.submitted_by_admin_id IS DISTINCT FROM ${actor.id}::uuid
        AND r.recommendation IN ('verified','rejected')
        AND NOT EXISTS (SELECT 1 FROM billing_manual_payment_final_decisions d WHERE d.payment_id = p.id)
      LIMIT 1
    `));
    if (!target) throw new AppError('This payment has no Finance recommendation or is no longer awaiting the Administrator’s decision.', { code: 'BILL_FINANCE_RECOMMENDATION_REQUIRED' });
    if (decision === 'approve') {
      if (target.recommendation !== 'verified') throw new AppError('Finance did not recommend verification. The Administrator may record a final rejection only.');
      const independentlyVerified = amountToMinorUnits(getStr(fd, 'verifiedAmount') ?? '', target.currency);
      if (independentlyVerified !== target.amount_minor || target.finance_amount_minor !== target.amount_minor || target.submitted_amount_minor !== target.amount_minor) {
        throw new AppError('The submitted amount, Finance-verified amount and Administrator-verified amount must all match the order price.', { code: 'BILL_AMOUNT_MISMATCH' });
      }
    }
    const result = rowsOf<{ payment_id: string; organisation_id: string; payment_status: string; entitlement_issued: boolean }>(await db.execute(sql`
      WITH locked AS MATERIALIZED (
        SELECT p.id, p.order_id, o.organisation_id, o.amount_minor, p.amount_minor AS submitted_amount_minor,
          r.verified_amount_minor AS finance_amount_minor
        FROM payment_transactions p
        JOIN election_orders o ON o.id = p.order_id
        JOIN billing_manual_payment_recommendations r ON r.payment_id = p.id
        JOIN billing_receipts current_evidence
          ON current_evidence.id = r.evidence_receipt_id
          AND current_evidence.order_id = o.id
          AND current_evidence.reference = p.provider_reference
        WHERE p.id = ${target.payment_id}::uuid AND p.status = 'awaiting_verification'
          AND o.status = 'pending' AND r.id = ${target.recommendation_id}
          AND r.recommendation = ${target.recommendation}
          AND r.review_round = (SELECT MAX(latest.review_round)
            FROM billing_manual_payment_recommendations latest WHERE latest.payment_id = p.id)
          AND r.evidence_receipt_id = ${target.evidence_receipt_id}::uuid
          AND current_evidence.id = (
            SELECT br.id FROM billing_receipts br
            WHERE br.order_id = o.id AND br.reference = p.provider_reference
            ORDER BY br.created_at DESC, br.id DESC LIMIT 1
          )
          AND NOT EXISTS (SELECT 1 FROM billing_manual_payment_final_decisions existing WHERE existing.payment_id = p.id)
          AND (${decision !== 'approve'}::boolean OR (o.amount_minor = p.amount_minor AND r.verified_amount_minor = o.amount_minor))
        FOR UPDATE OF p, o
      ), decision AS (
        INSERT INTO billing_manual_payment_final_decisions
          (payment_id, administrator_id, recommendation_id, evidence_receipt_id, decision, verified_amount_minor, note)
        SELECT id, ${actor.id}::uuid, ${target.recommendation_id}::uuid, ${target.evidence_receipt_id}::uuid, ${decision === 'approve' ? 'verified' : 'rejected'},
          ${decision === 'approve' ? target.amount_minor : null}::integer, ${note}::text
        FROM locked
        WHERE ${decision === 'reject' || target.recommendation === 'verified'}
        ON CONFLICT (payment_id) DO NOTHING
        RETURNING payment_id
      ), changed AS (
        UPDATE payment_transactions p SET
          status = ${decision === 'approve' ? 'confirmed' : 'rejected'},
          verified_by_admin_id = ${actor.id}::uuid,
          verified_at = now(), updated_at = now(),
          verification_metadata = p.verification_metadata || jsonb_build_object(
            'administratorDecision', ${decision === 'approve' ? 'verified' : 'rejected'}::text,
            'administratorNote', ${note}::text, 'financeRecommendation', ${target.recommendation}::text)
        FROM locked l, decision d
        WHERE p.id = l.id
        RETURNING p.order_id, p.id
      ), order_update AS (
        UPDATE election_orders o SET status = ${decision === 'approve' ? 'paid' : 'failed'}, updated_at = now()
        FROM changed c WHERE o.id = c.order_id
        RETURNING o.id, o.organisation_id
      ), issued AS (
        INSERT INTO election_entitlements (organisation_id, source, order_id, status)
        SELECT organisation_id, 'purchase', id, 'available' FROM order_update
        WHERE ${decision === 'approve'}::boolean
        ON CONFLICT (order_id) DO NOTHING
        RETURNING id
      ), event AS (
        INSERT INTO billing_manual_payment_review_events (payment_id, actor_admin_id, event_type,
          expected_amount_minor, submitted_amount_minor, verified_amount_minor, note)
        SELECT l.id, ${actor.id}::uuid, ${decision === 'approve' ? 'approval_recorded' : 'rejected'},
          l.amount_minor, l.submitted_amount_minor,
          ${decision === 'approve' ? target.amount_minor : null}::integer, ${note}::text
        FROM locked l JOIN order_update o ON o.id = l.order_id
        RETURNING payment_id
      )
      SELECT c.id AS payment_id, o.organisation_id,
        p.status AS payment_status,
        (EXISTS (SELECT 1 FROM issued) OR EXISTS (SELECT 1 FROM election_entitlements e WHERE e.order_id = o.id)) AS entitlement_issued
      FROM changed c
      JOIN order_update o ON o.id = c.order_id
      JOIN payment_transactions p ON p.id = c.id
    `));
    if (!result.length) throw new AppError('The final decision was already recorded or the payment state changed. Refresh and inspect the payment before retrying.', { code: 'BILL_FINAL_DECISION_EXISTS' });
    const completed = result[0];
    if (!completed) throw new AppError('The final decision could not be confirmed. Refresh and inspect the payment before retrying.', { code: 'BILL_FINAL_DECISION_EXISTS' });
    if (decision === 'approve' && !completed.entitlement_issued) throw new AppError('Payment was confirmed, but the entitlement could not be verified. Stop and inspect this order before retrying.', { code: 'BILL_ENTITLEMENT_UNCONFIRMED' });
    await audit(actor, decision === 'approve' ? 'manual.administrator_verified' : 'manual.administrator_rejected', target.organisation_id, orderId, {
      financeRecommendation: target.recommendation, verifiedAmountMinor: decision === 'approve' ? target.amount_minor : null, note,
    });
    await queueBillingNotice(orderId, decision === 'approve' ? 'manual.approve' : 'manual.reject', 'Payment review completed',
      decision === 'approve'
        ? 'Your payment was confirmed and your election entitlement is available.'
        : 'Your payment was not confirmed. Contact BallotBox support for details.');
    refresh();
    return decision === 'approve' ? 'Payment verified and entitlement issued.' : 'Payment rejected by the Administrator.';
  });
}

/** Record the first time an authorised platform billing reviewer opens a payment request. */
export async function markManualPaymentViewed(orderId: string) {
  const actor = await requireAdminAction();
  const canView = await hasPlatformPermission(actor, 'platform.billing.view') || await hasPlatformPermission(actor, 'platform.billing.finance_review') || await hasPlatformPermission(actor, 'platform.billing.final_decision');
  if (!canView) throw new AppError('You do not have permission to view platform payment requests.');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
    throw new AppError('Invalid payment request.');
  }
  const result = rowsOf<{ payment_id: string }>(await getDb().execute(sql`
    INSERT INTO billing_manual_payment_views (payment_id, admin_id)
    SELECT p.id, ${actor.id}::uuid
    FROM payment_transactions p
    WHERE p.order_id = ${orderId}::uuid AND p.status = 'awaiting_verification'
    ON CONFLICT (payment_id, admin_id) DO NOTHING
    RETURNING payment_id
  `));
  if (result.length) revalidatePath('/admin/billing');
}

export async function saveManualApprovalThreshold(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const threshold = Number(getStr(fd, 'thresholdMinor'));
    if (!Number.isSafeInteger(threshold) || threshold < 0 || threshold > 2147483647) throw new AppError('Enter a valid threshold in minor currency units (zero is allowed).');
    await getDb().insert((await import('@/lib/db/schema')).platformSettings)
      .values({ key: 'billing_manual_approval_threshold_minor', value: threshold, updatedBy: actor.id })
      .onConflictDoUpdate({ target: (await import('@/lib/db/schema')).platformSettings.key, set: { value: threshold, updatedBy: actor.id, updatedAt: new Date() } });
    await audit(actor, 'manual_approval_threshold.update', null, 'platform', { thresholdMinor: threshold });
    refresh();
    return 'Manual payment approval threshold saved.';
  });
}

export async function saveBillingPlan(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const idValue = getStr(fd, 'planId');
    const name = (getStr(fd, 'name') ?? '').trim();
    const description = (getStr(fd, 'description') ?? '').trim() || null;
    const amountMinor = Number(getStr(fd, 'amountMinor'));
    const currency = (getStr(fd, 'currency') ?? '').trim().toUpperCase();
    const status = getStr(fd, 'status');
    const sortOrder = Number(getStr(fd, 'sortOrder') ?? '0');
    if (name.length < 2 || name.length > 100 || (description?.length ?? 0) > 500) throw new AppError('Enter a plan name (2–100 characters) and description up to 500 characters.');
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > 2147483647 || !/^[A-Z]{3}$/.test(currency)) throw new AppError('Enter a valid price and three-letter currency.');
    if (!Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 10000) throw new AppError('Enter a valid display order.');
    if (!['draft','active','archived'].includes(status ?? '')) throw new AppError('Choose a valid plan status.');
    const { billingPlans } = await import('@/lib/db/schema');
    if (idValue) {
      const id = uuidField(fd, 'planId');
      const [existing] = await getDb().select({ id: billingPlans.id }).from(billingPlans).where(eq(billingPlans.id, id)).limit(1);
      if (!existing) throw new AppError('Billing plan not found.');
      await getDb().update(billingPlans).set({ name, description, amountMinor, currency, status: status as 'draft'|'active'|'archived', sortOrder, updatedByAdminId: actor.id, updatedAt: new Date() }).where(eq(billingPlans.id, id));
      await audit(actor, 'plan.update', null, id, { name, amountMinor, currency, status, sortOrder });
    } else {
      const id = randomUUID();
      await getDb().insert(billingPlans).values({ id, name, description, amountMinor, currency, status: status as 'draft'|'active'|'archived', sortOrder, createdByAdminId: actor.id, updatedByAdminId: actor.id });
      await audit(actor, 'plan.create', null, id, { name, amountMinor, currency, status, sortOrder });
    }
    refresh();
    return 'Billing plan saved. Existing orders retain their saved plan and price.';
  });
}

export async function grantBillingEntitlement(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const organisationId = uuidField(fd, 'organisationId');
    const source = getStr(fd, 'source');
    if (source !== 'promotion' && source !== 'manual_grant') throw new AppError('Choose a grant type.');
    const note = reason(fd);
    const [org] = await getDb().select({ id: organisations.id }).from(organisations).where(eq(organisations.id, organisationId)).limit(1);
    if (!org) throw new AppError('Organisation not found.');

    const id = randomUUID();
    await getDb().insert((await import('@/lib/db/schema')).electionEntitlements).values({ id, organisationId, source, status: 'available', issuedByAdminId: actor.id });
    await audit(actor, 'entitlement.grant', organisationId, id, { source, reason: note });
    refresh();
    return 'One election entitlement granted.';
  });
}

/** Hold an unused purchased entitlement while its full refund is processed. */
export async function requestBillingRefund(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const orderId = uuidField(fd, 'orderId');
    const note = reason(fd);
    const reference = 'bbx-refund-' + randomUUID().replaceAll('-', '');
    const result = rowsOf<{ organisation_id: string; provider: string; provider_reference: string }>(await getDb().execute(sql`
      WITH target AS MATERIALIZED (
        SELECT o.id, o.organisation_id, e.id AS entitlement_id, p.provider, p.provider_reference
        FROM election_orders o JOIN election_entitlements e ON e.order_id = o.id
        JOIN payment_transactions p ON p.order_id = o.id
        WHERE o.id = ${orderId}::uuid AND o.status = 'paid' AND e.status = 'available'
          AND e.source = 'purchase' AND p.status = 'confirmed'
        FOR UPDATE OF o, e, p
      ), held AS (
        UPDATE election_entitlements e SET status = 'refund_pending', updated_at = now()
        FROM target t WHERE e.id = t.entitlement_id RETURNING e.order_id
      ), created AS (
        INSERT INTO billing_refunds (order_id, reference, reason, requested_by_admin_id)
        SELECT order_id, ${reference}, ${note}, ${actor.id}::uuid FROM held RETURNING order_id
      )
      SELECT t.organisation_id, t.provider, t.provider_reference FROM target t JOIN created c ON c.order_id = t.id
    `));
    const target = result[0];
    if (!target) throw new AppError('Only an unused, paid purchase can be refunded.');
    await audit(actor, 'refund.request', target.organisation_id, orderId, { reference, reason: note });
    await queueBillingNotice(orderId, 'refund.request', 'Refund requested', 'A refund has been requested for your election entitlement.');
    if (target.provider === 'paystack') {
      try {
        await initiateFullRefund(target.provider_reference, reference, note);
        await getDb().update(billingRefunds).set({ status: 'processing', updatedAt: new Date() }).where(eq(billingRefunds.reference, reference));
      } catch {
        refresh();
        return 'Refund request saved. Check its provider status before retrying.';
      }
    }

    refresh();
    return target.provider === 'paystack' ? 'Refund submitted to Paystack.' : 'Manual refund requested. Record completion after returning the funds.';
  });
}

export async function updateBillingRefund(_prev: ActionState, fd: FormData) {
  return run(async () => {
    const actor = await requireSuperAction();
    const orderId = uuidField(fd, 'orderId');
    const [row] = rowsOf<{ reference: string; reason: string; provider: string; provider_reference: string; amount_minor: number; currency: string }>(await getDb().execute(sql`
      SELECT r.reference, r.reason, p.provider, p.provider_reference, o.amount_minor, o.currency
      FROM billing_refunds r JOIN election_orders o ON o.id = r.order_id
      JOIN payment_transactions p ON p.order_id = o.id
      WHERE o.id = ${orderId}::uuid AND r.status IN ('requested','processing') LIMIT 1
    `));
    if (!row) throw new AppError('No pending refund found.');
    if (row.provider !== 'paystack') {
      const receipt = getStr(fd, 'receipt') ?? '';
      if (receipt.length < 5 || receipt.length > 100) throw new AppError('Enter the external refund receipt reference.');
      if (!await completeBillingRefund(orderId, actor, receipt)) throw new AppError('This refund cannot be completed.', { code: 'BILL_REFUND_RECONCILIATION' });
    } else {
      let remote = await fetchRefund(row.reference);
      if (!remote) remote = await initiateFullRefund(row.provider_reference, row.reference, row.reason);
      if (!remote || remote.amount !== row.amount_minor || remote.currency !== row.currency) throw new AppError('Paystack refund details could not be matched.', { code: 'BILL_REFUND_RECONCILIATION' });
      if (remote.status === 'processed') {
        if (!await completeBillingRefund(orderId, actor)) throw new AppError('This refund cannot be completed.');
      } else if (remote.status === 'failed' || remote.status === 'rejected') {
        await failBillingRefund(orderId);
        await audit(actor, 'refund.failed', null, orderId, {});
      } else {
        await getDb().update(billingRefunds).set({ status: 'processing', updatedAt: new Date() }).where(eq(billingRefunds.reference, row.reference));
      }
    }
    refresh();
    return 'Refund status updated.';
  });
}
