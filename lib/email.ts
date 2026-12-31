import { renderElectionEmailShell, renderEmailButton, type ElectionEmailBranding } from './email-branding';
import { sendMessage } from './messaging';
import type { SendInput, SendResult } from './messaging/types';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export class EmailDeliveryError extends Error {
  constructor(
    message: string,
    readonly reason: string,
    readonly safeToRetry: boolean,
  ) {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}

async function deliverEmail(message: SendInput, unconfiguredMessage = 'Email is not configured.'): Promise<Extract<SendResult, { ok: true }>> {
  const result = await sendMessage('email', message);
  if (result.ok) return result;
  const safeToRetry = result.reason === 'channel_not_configured' || result.safeToFallback === true;
  const messageText = result.reason === 'channel_not_configured' ? unconfiguredMessage : 'Email provider rejected the message';
  throw new EmailDeliveryError(messageText, result.reason, safeToRetry);
}

/** Sends a one-time administrator setup link directly to the newly created account. */
export async function sendAdminSetupEmail(args: { to: string; name: string; roleLabel: string; link: string; branding?: ElectionEmailBranding; idempotencyKey?: string }) {
  const greeting = `Hello ${esc(args.name)},`;
  const subject = 'Set up your Ballot Box administrator account';
  // Platform-created administrator accounts use Ballot Box identity. Only
  // organisation-created EM/AEM invitations retain organisation letterhead.
  const emailBranding = args.roleLabel.startsWith('BallotBox Platform Staff') || args.roleLabel.startsWith('Admin - ')
    ? undefined
    : args.branding;
  const text = [
    greeting,
    '',
    `A ${args.roleLabel} account has been created for you on Ballot Box.`,
    'Use the secure link below to set your password and activate your account:',
    args.link,
    '',
    'This link expires in 30 minutes and can only be used once.',
    'If you were not expecting this invitation, contact the person who created your account.',
  ].join('\n');
  const html = renderElectionEmailShell(
    `<p>${greeting}</p><p>A <strong>${esc(args.roleLabel)}</strong> account has been created for you on Ballot Box.</p><p>Use the secure link below to set your password and activate your account.</p>${renderEmailButton('Set up my account', args.link)}<p style="color:#555">This link expires in 30 minutes and can only be used once. If you were not expecting this invitation, contact the person who created your account.</p>`,
    emailBranding,
  );
  const brandedName = emailBranding?.brandingMode && emailBranding.brandingMode !== 'none' && emailBranding.brandingOrgName?.trim()
    ? `${emailBranding.brandingOrgName.trim().slice(0, 70)} via Ballot Box`
    : undefined;
  return deliverEmail({ to: args.to, fromName: brandedName, subject, text, html, templateKey: 'admin_invitation', idempotencyKey: args.idempotencyKey });
}

/** Throws on failure; callers record per-voter status ('sent' / 'failed'). */
export async function sendInvitationEmail(args: {
  to: string;
  name: string | null;
  electionTitle: string;
  link: string;
  closesAt: Date;
  branding?: ElectionEmailBranding;
}) {
  const greeting = args.name ? `Hello ${esc(args.name)},` : 'Hello,';
  const closes = args.closesAt.toUTCString();
  const brandedName = args.branding?.brandingMode && args.branding.brandingMode !== 'none' && args.branding.brandingOrgName
    ? `${args.branding.brandingOrgName.trim().slice(0, 70)} via Ballot Box`
    : undefined;
  await deliverEmail({
    to: args.to,
    fromName: brandedName,
    subject: `Your voting link: ${args.electionTitle}`,
    text:
      `${args.name ? `Hello ${args.name},` : 'Hello,'}\n\n` +
      `You are invited to vote in "${args.electionTitle}".\n\n` +
      `Your personal link (works once, do not share it):\n${args.link}\n\nVoting closes: ${closes}\n`,
    html: renderElectionEmailShell(`<p>${greeting}</p><p>You are invited to vote in <strong>${esc(args.electionTitle)}</strong>.</p>${renderEmailButton('Open your personal voting link', args.link)}<p style="color:#555">This link works once. Please do not share it.<br>Voting closes: ${esc(closes)}</p>`, args.branding),
    templateKey: 'voter_invitation',
  }, 'Email is not configured. Use "Export links as CSV" instead.');
}

/** Throws on failure; the caller keeps the public response generic either way. */
export async function sendPasswordResetEmail(args: { to: string; name: string; link: string }) {
  const greeting = `Hello ${esc(args.name)},`;
  await deliverEmail({
    to: args.to,
    subject: 'Reset your Ballot Box password',
    text:
      `${args.name ? `Hello ${args.name},` : 'Hello,'}\n\n` +
      `Use this link to set a new password. It expires in 30 minutes and works once:\n${args.link}\n\n` +
      'If you did not request this, you can ignore this email.\n',
    html: renderElectionEmailShell(
      `<p>${greeting}</p><p>Use the link below to set a new password.</p>` +
      `<p><a href="${esc(args.link)}">Set a new password</a></p>` +
      '<p style="color:#555">This link expires in 30 minutes and works once. If you did not request it, ignore this email.</p>',
    ),
    templateKey: 'password_reset',
  });
}

/**
 * Asks a nominee to accept or decline their nomination. The link is single-use
 * and expires after the election's consent window. Throws on failure.
 */
export async function sendConsentEmail(args: {
  to: string;
  name: string;
  electionTitle: string;
  position: string | null;
  link: string;
  expiresAt: Date;
  hours: number;
  branding?: ElectionEmailBranding;
}) {
  const greeting = `Hello ${esc(args.name)},`;
  const position = args.position ? ` for ${esc(args.position)}` : '';
  const expires = args.expiresAt.toUTCString();
  await deliverEmail({
    to: args.to,
    fromName: args.branding?.brandingOrgName ? `${args.branding.brandingOrgName} via Ballot Box` : undefined,
    subject: `Consent needed: ${args.electionTitle}`,
    text:
      `Hello ${args.name},\n\n` +
      `You have been nominated${args.position ? ` for ${args.position}` : ''} in "${args.electionTitle}".\n\n` +
      `To appear on the ballot you need to give consent, add a photo and (optionally) a short bio:\n${args.link}\n\n` +
      `This link works once and expires in ${args.hours} hours (${expires}).\n` +
      'If you were not expecting this, you can ignore this email and you will not appear on the ballot.\n',
    html: renderElectionEmailShell(`<p>${greeting}</p><p>You have been nominated${position} in <strong>${esc(args.electionTitle)}</strong>.</p>${renderEmailButton('Review and respond to the nomination', args.link)}<p style="color:#555">This link works once and expires in ${args.hours} hours (${esc(expires)}). If you were not expecting this, ignore this email and you will not appear on the ballot.</p>`, args.branding),
    templateKey: 'nomination_consent',
  });
}

/** One-time code proving the recipient is on an election's voter roll. Throws on failure. */
export async function sendNominationOtpEmail(args: {
  to: string;
  name: string | null;
  electionTitle: string;
  code: string;
  minutes: number;
  branding?: ElectionEmailBranding;
}) {
  const greeting = args.name ? `Hello ${esc(args.name)},` : 'Hello,';
  await deliverEmail({
    to: args.to,
    fromName: args.branding?.brandingOrgName ? `${args.branding.brandingOrgName} via Ballot Box` : undefined,
    subject: `Your nomination code: ${args.electionTitle}`,
    text:
      `${args.name ? `Hello ${args.name},` : 'Hello,'}\n\n` +
      `Your code to nominate in "${args.electionTitle}" is:\n\n${args.code}\n\n` +
      `It expires in ${args.minutes} minutes and can be used once.\n` +
      'If you did not request this, you can ignore this email.\n',
    html: renderElectionEmailShell(`<p>${greeting}</p><p>Your code to nominate in <strong>${esc(args.electionTitle)}</strong> is:</p><p style="font-size:28px;letter-spacing:6px;font-weight:700">${esc(args.code)}</p><p style="color:#555">It expires in ${args.minutes} minutes and can be used once. If you did not request this, ignore this email.</p>`, args.branding),
    templateKey: 'nomination_otp',
  });
}

/** Sends the official-email verification link for a public organisation application. */
export async function sendOrganisationApplicationVerificationEmail(args: { to: string; organisationName: string; link: string }) {
  const name = esc(args.organisationName);
  await deliverEmail({
    to: args.to,
    subject: 'Verify your BallotBox organisation application',
    text: `Hello,\n\nBallotBox received an organisation application for ${args.organisationName}. Verify the organisation's official email using this one-time link (expires in 30 minutes):\n${args.link}\n\nIf you did not submit this application, ignore this email. No organisation or administrator account is created by submitting an application.\n`,
    html: renderElectionEmailShell(`<p>Hello,</p><p>BallotBox received an organisation application for <strong>${name}</strong>.</p>${renderEmailButton('Verify official email', args.link)}<p style="color:#555">This one-time link expires in 30 minutes. If you did not submit this application, ignore this email. Submitting an application does not create an organisation or administrator account.</p>`),
    templateKey: 'organisation_application_verification',
  });
}


/** Sends a one-time authorisation link to the independently supplied applicant contact email. */
export async function sendOrganisationApplicationEmailCorrectionAuthorisation(args: { to: string; organisationName: string; link: string }) {
  const name = esc(args.organisationName);
  await deliverEmail({
    to: args.to,
    subject: 'Authorise an email correction for your BallotBox application',
    text: `Hello,\n\nA request was made to correct the official email address for the BallotBox organisation application for ${args.organisationName}. To authorise this change, use this one-time link (expires in 30 minutes):\n${args.link}\n\nIf you did not request this change, ignore this email. The official email address will not be changed unless this link is confirmed.\n`,
    html: renderElectionEmailShell(`<p>Hello,</p><p>A request was made to correct the official email address for the BallotBox organisation application for <strong>${name}</strong>.</p>${renderEmailButton('Authorise email correction', args.link)}<p style="color:#555">This one-time link expires in 30 minutes. If you did not request this change, ignore this email.</p>`),
    templateKey: 'organisation_application_email_correction',
  });
}
