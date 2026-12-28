export type ErrorSeverity = 'error' | 'warning' | 'info';

export const ERROR_CATALOGUE = {
  SYS_UNEXPECTED: {
    title: "We couldn't complete this request",
    message: 'We could not confirm whether the request completed.',
    nextStep: 'Do not submit the same action again yet. Refresh this page and check the current record status and activity history first.',
    whereToGo: 'Stay on this screen, then open the affected record or its activity/history panel. For payment work, use Platform Billing → Payment Review; for organisation billing, use Billing → Orders.',
    contact: 'If the record still looks incorrect, contact the Administrator responsible for this area and provide the reference number. Organisation System Admins should contact the BallotBox Administrator; Finance reviewers should escalate final-decision issues to the Administrator.',
    severity: 'error', retryable: false, operationMayHaveChanged: true,
  },
  SYS_VALIDATION: {
    title: 'Check the information entered',
    message: 'Some information is missing or invalid.',
    nextStep: 'Review the highlighted fields and correct them.',
    severity: 'warning', retryable: false,
  },
  SYS_RATE_LIMITED: {
    title: 'Please wait before trying again', message: 'There have been too many requests in a short time.',
    nextStep: 'Wait a few minutes, then try again.', severity: 'warning', retryable: true,
  },
  AUTH_INVALID_CREDENTIALS: {
    title: 'Sign-in details not accepted',
    message: 'The email or password is incorrect, or too many attempts were made.',
    nextStep: 'Check the details or wait a few minutes before trying again.',
    severity: 'error', retryable: true,
  },
  AUTH_RESET_LINK_INVALID: {
    title: 'Reset link no longer works', message: 'This password reset link is invalid or has expired.',
    nextStep: 'Ask a super admin to send a new reset link.', severity: 'warning', retryable: false,
  },
  AUTH_TOO_MANY_ATTEMPTS: {
    title: 'Please wait before trying again', message: 'There have been too many sign-in or password reset attempts.',
    nextStep: 'Wait a few minutes, then try again.', severity: 'warning', retryable: true,
  },
  PERM_DENIED: {
    title: 'You do not have access',
    message: 'Your account is not allowed to perform this action.',
    nextStep: 'Contact an election manager if you think you need this access.',
    severity: 'error', retryable: false,
  },
  ELC_ENTITLEMENT_REQUIRED: {
    title: 'An election entitlement is required',
    message: 'This organisation has no available paid election entitlement, or already has an active real election.',
    nextStep: 'Purchase an election entitlement or complete the organisation’s active real election before creating another.',
    severity: 'warning', retryable: false,
  },
  ELC_SETTINGS_LOCKED: {
    title: 'Election settings are locked', message: 'This election can no longer be changed in its current state.',
    nextStep: 'Check the election status. Ask an election manager about any approved lifecycle action.', severity: 'warning', retryable: false,
  },
  ELC_LAUNCH_BLOCKED: {
    title: 'Election is not ready to launch', message: 'Some required election setup is incomplete.',
    nextStep: 'Review the election checklist and resolve each item before launching.', severity: 'warning', retryable: false,
  },
  TPL_SOURCE_INVALID: {
    title: 'Template source is unavailable', message: 'Only a closed or published election can be reused as a template.',
    nextStep: 'Choose a closed or published election, then try again.', severity: 'warning', retryable: false,
  },
  VTR_IMPORT_INVALID: {
    title: 'Voter file could not be imported', message: 'The CSV is too large or has no new valid voter records.',
    nextStep: 'Check the CSV format and preview its rows before importing.', severity: 'warning', retryable: false,
  },
  VOT_INVALID_LINK: {
    title: 'Voting link not available', message: 'This voting link could not be matched to an active voter record.',
    nextStep: 'Check that you copied the whole link, or ask your election officer for a new one.', severity: 'error', retryable: false,
  },
  VOT_LINK_EXPIRED: {
    title: 'Voting link expired', message: 'This personal voting link has expired.',
    nextStep: 'Ask your election officer for a current link.', severity: 'warning', retryable: false,
  },
  VOT_NOT_OPEN: {
    title: 'Voting has not opened', message: 'The scheduled voting period has not started.',
    nextStep: 'Return to this link when the opening time arrives.', severity: 'info', retryable: false,
  },
  VOT_CLOSED: {
    title: 'Voting has closed', message: 'The scheduled voting period has ended.',
    nextStep: 'Contact your election officer if you need help.', severity: 'info', retryable: false,
  },
  VOT_ALREADY_RECORDED: {
    title: 'Vote already recorded', message: 'A ballot has already been recorded for this election.',
    nextStep: 'No further action is needed.', severity: 'info', retryable: false,
  },
  VOT_INVALID_SELECTION: {
    title: 'Review your selections', message: 'The selections could not be accepted.',
    nextStep: 'Return to the ballot and choose only the available options for each position.', severity: 'warning', retryable: false,
  },
  VOT_VENUE_REQUIRED: {
    title: 'Confirm you are at the venue', message: 'This election requires a current venue check.',
    nextStep: 'Scan the code displayed at the venue or ask the election officer for help.', severity: 'warning', retryable: true,
  },
  VOT_MEMBERSHIP_REQUIRED: {
    title: 'Verify your eligibility', message: 'Your voter eligibility needs to be verified before voting.',
    nextStep: 'Complete the membership verification on this page, then return to the ballot.', severity: 'warning', retryable: true,
  },
  VOT_RATE_LIMITED: {
    title: 'Please wait before trying again', message: 'There have been too many requests in a short time.',
    nextStep: 'Wait a few minutes, then continue.', severity: 'warning', retryable: true,
  },
  VOT_SUBMISSION_UNCERTAIN: {
    title: 'Checking your vote', message: 'We could not confirm whether your ballot was recorded.',
    nextStep: 'Check the submission status before trying to vote again.', severity: 'warning', retryable: true,
  },
  RUN_INVALID_LINK: {
    title: 'Runoff link not available', message: 'This runoff link could not be matched to an eligible voter.',
    nextStep: 'Check that you copied the whole link, or ask your election officer for a current link.', severity: 'error', retryable: false,
  },
  RUN_NOT_OPEN: {
    title: 'Runoff voting has not opened', message: 'The scheduled runoff voting period has not started.',
    nextStep: 'Return to this link when runoff voting opens.', severity: 'info', retryable: false,
  },
  RUN_CLOSED: {
    title: 'Runoff voting has closed', message: 'The scheduled runoff voting period has ended.',
    nextStep: 'Contact your election officer if you need help.', severity: 'info', retryable: false,
  },
  RUN_ALREADY_RECORDED: {
    title: 'Runoff vote already recorded', message: 'A ballot has already been recorded for this runoff round.',
    nextStep: 'No further action is needed.', severity: 'info', retryable: false,
  },
  RUN_NOT_ELIGIBLE: {
    title: 'Not eligible for this runoff', message: 'This voter record is not included in this runoff round.',
    nextStep: 'Contact your election officer to check your runoff invitation.', severity: 'error', retryable: false,
  },
  RUN_INVALID_SELECTION: {
    title: 'Review your runoff selection', message: 'The selection is not valid for this runoff.',
    nextStep: 'Choose only from the contestants shown for this tied position.', severity: 'warning', retryable: false,
  },
  RUN_SUBMISSION_UNCERTAIN: {
    title: 'Checking your runoff vote', message: 'We could not confirm whether your runoff ballot was recorded.',
    nextStep: 'Check the submission status before trying to vote again.', severity: 'warning', retryable: true,
  },
  PIN_VERIFICATION_EXPIRED: {
    title: 'Verification expired', message: 'Your verification session has expired.',
    nextStep: 'Request a new verification code and try again.', severity: 'warning', retryable: true,
  },
  PIN_VERIFICATION_FAILED: {
    title: 'Details could not be verified', message: 'The details or verification code were not accepted.',
    nextStep: 'Check your details or request a new verification code.', severity: 'error', retryable: true,
  },
  NOM_PERIOD_CLOSED: {
    title: 'Nominations are closed', message: 'The nomination period is not accepting submissions now.',
    nextStep: 'Contact the election organiser if you believe this is incorrect.', severity: 'info', retryable: false,
  },
  NOM_ALREADY_SUBMITTED: {
    title: 'Submission already received', message: 'A nomination or suggestion using these details has already been received.',
    nextStep: 'Contact the election organiser if you need to correct your submission.', severity: 'info', retryable: false,
  },
  FILE_UPLOAD_FAILED: {
    title: 'Upload did not finish', message: 'The file could not be uploaded.',
    nextStep: 'Check your connection and file type, then try again.', severity: 'error', retryable: true,
  },
  FILE_IMPORT_PARTIAL: {
    title: 'Import stopped before all rows were saved',
    message: 'Some valid voter rows were saved before the import stopped.',
    nextStep: 'Refresh the voter list to confirm saved rows. Then preview the same CSV again; existing records will be skipped.',
    severity: 'warning', retryable: false, operationMayHaveChanged: true,
  },
  BILL_FINANCE_REVIEW_STALE: {
    title: 'This payment is no longer awaiting Finance review',
    message: 'The payment status or evidence changed before the Finance recommendation could be saved.',
    nextStep: 'Refresh the order and review its latest status, receipt evidence and activity history. If it is already reviewed, do not submit another recommendation.',
    whereToGo: 'Platform Billing → Payment Review → open the affected order and inspect Finance review history.',
    contact: 'Contact the Administrator if the order remains stuck or its history does not match its status.',
    severity: 'warning', retryable: false, operationMayHaveChanged: false,
  },
  BILL_FINAL_DECISION_EXISTS: {
    title: 'A final decision is already recorded',
    message: 'This payment has already received an Administrator final decision or its state has changed.',
    nextStep: 'Do not approve or reject it again. Refresh the order and confirm the final decision, payment status and entitlement history.',
    whereToGo: 'Platform Billing → Payment Review → open the order, then inspect Final Decision and Entitlement History.',
    contact: 'If the final decision and order status disagree, contact the Administrator for a reconciliation review.',
    severity: 'warning', retryable: false, operationMayHaveChanged: true,
  },
  BILL_FINANCE_RECOMMENDATION_REQUIRED: {
    title: 'Finance recommendation required',
    message: 'The Administrator cannot approve this payment until Finance has recorded a current recommendation.',
    nextStep: 'Ask an assigned Finance reviewer to verify the receipt, reference and amount, then record a recommendation. The Administrator may record a final rejection where permitted.',
    whereToGo: 'Platform Billing → Payment Review → Finance Review History.',
    contact: 'Contact the platform Finance team if no assigned reviewer can complete the review.',
    severity: 'warning', retryable: false,
  },
  BILL_AMOUNT_MISMATCH: {
    title: 'The verified amount does not match the order',
    message: 'The submitted and independently verified amounts must exactly match the election price. No entitlement was issued.',
    nextStep: 'Recheck the original receipt and receiving-account record. If the amount is genuinely different, do not approve; record the appropriate Finance recommendation and escalate to the Administrator.',
    whereToGo: 'Platform Billing → Payment Review → order evidence and verified amount fields.',
    contact: 'Contact the platform Finance team for evidence checks; the Administrator makes the final decision.',
    severity: 'warning', retryable: false,
  },
  BILL_ENTITLEMENT_UNCONFIRMED: {
    title: 'Payment confirmed; entitlement needs checking',
    message: 'Payment was confirmed, but the entitlement could not be verified.',
    nextStep: 'Stop. Do not approve again or manually grant another entitlement. Refresh the order and check entitlement history before taking any further action.',
    whereToGo: 'Platform Billing → Payment Review → affected order, then Entitlement History.',
    contact: 'Contact the Administrator immediately with the order ID and support reference so the payment and entitlement can be reconciled.',
    severity: 'error', retryable: false, operationMayHaveChanged: true,
  },
  BILL_REFUND_RECONCILIATION: {
    title: 'Refund could not be confirmed',
    message: 'The refund provider response and the local refund record could not be reconciled.',
    nextStep: 'Do not submit another refund. Check the provider transaction and local refund history first.',
    whereToGo: 'Platform Billing → Refunds → open the affected order and inspect its refund history.',
    contact: 'Contact the Administrator and Finance team with the order ID and provider reference.',
    severity: 'error', retryable: false, operationMayHaveChanged: true,
  },
  RES_EXPORT_FAILED: {
    title: 'Results export could not be completed',
    message: 'BallotBox could not generate or deliver the requested results file.',
    nextStep: 'Check whether the file downloaded. If it did not, refresh the Results page and try once more. If the error returns, keep the reference number and ask support to investigate.',
    whereToGo: 'Election → Results → Export results.',
    contact: 'Contact the assigned Election Manager or BallotBox Administrator.',
    severity: 'error', retryable: true, operationMayHaveChanged: false,
  },
  RES_NOT_AVAILABLE: {
    title: 'Results are not available', message: 'Results cannot be shown in the election’s current state.',
    nextStep: 'Check the election status or ask an election manager.',
    whereToGo: 'Election → Results.',
    contact: 'Contact an assigned Election Manager if results should be available.',
    severity: 'info', retryable: false,
  },
} as const satisfies Record<string, {
  title: string; message: string; nextStep: string; whereToGo?: string; contact?: string; severity: ErrorSeverity; retryable: boolean; operationMayHaveChanged?: boolean;
}>;

export type ErrorCode = keyof typeof ERROR_CATALOGUE;
export type ErrorPresentation = (typeof ERROR_CATALOGUE)[ErrorCode] & { code: ErrorCode };

export function errorPresentation(code: ErrorCode): ErrorPresentation {
  return { code, ...ERROR_CATALOGUE[code] };
}

export function errorPayload(code: ErrorCode, overrides: { message?: string; referenceId?: string } = {}) {
  const details = errorPresentation(code);
  return {
    ok: false,
    code: details.code,
    errorCode: details.code,
    title: details.title,
    error: overrides.message ?? details.message,
    nextStep: details.nextStep,
    ...('whereToGo' in details && details.whereToGo ? { whereToGo: details.whereToGo } : {}),
    ...('contact' in details && details.contact ? { contact: details.contact } : {}),
    severity: details.severity,
    retryable: details.retryable,
    ...('operationMayHaveChanged' in details ? { operationMayHaveChanged: details.operationMayHaveChanged } : {}),
    ...(overrides.referenceId ? { referenceId: overrides.referenceId } : {}),
  };
}
