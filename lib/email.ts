import { Resend } from 'resend';
import { getEnv } from './env';
import { renderElectionEmailShell, renderEmailButton, type ElectionEmailBranding } from './email-branding';
import { formatEmailFrom } from './messaging/email-sender';
import { sendMessage } from './messaging';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');


/** Sends a one-time administrator setup link directly to the newly created account. */
export async function sendAdminSetupEmail(args: { to: string; name: string; roleLabel: string; link: string; branding?: ElectionEmailBranding }) {
  const env = getEnv();
  if (!env.EMAIL_FROM) throw new Error('Email sender is not configured.');
  const greeting = `Hello ${esc(args.name)},`;
  const subject = 'Set up your Ballot Box administrator account';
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
    args.branding,
  );
  const brandedName = args.branding?.brandingMode && args.branding.brandingMode !== 'none' && args.branding.brandingOrgName?.trim()
    ? `${args.branding.brandingOrgName.trim().slice(0, 70)} via Ballot Box`
    : undefined;
  const result = await sendMessage('email', { to: args.to, fromName: brandedName, subject, text, html, templateKey: 'admin_invitation' });
  if (!result.ok) throw new Error(`Admin invitation email could not be sent: ${result.reason}`);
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
  const env = getEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    throw new Error('Email is not configured (RESEND_API_KEY / EMAIL_FROM). Use "Export links as CSV" instead.');
  }
  const resend = new Resend(env.RESEND_API_KEY);
  const greeting = args.name ? `Hello ${esc(args.name)},` : 'Hello,';
  const closes = args.closesAt.toUTCString();
  const { error } = await resend.emails.send({
    from: formatEmailFrom(env, args.branding?.brandingMode && args.branding.brandingMode !== 'none' && args.branding.brandingOrgName ? `${args.branding.brandingOrgName.trim().slice(0, 70)} via Ballot Box` : undefined),
    to: args.to,
    subject: `Your voting link: ${args.electionTitle}`,
    text:
      `${args.name ? `Hello ${args.name},` : 'Hello,'}\n\nYou are invited to vote in "${args.electionTitle}".\n\n` +
      `Your personal link (works once, do not share it):\n${args.link}\n\nVoting closes: ${closes}\n`,
    html:
      renderElectionEmailShell(`<p>${greeting}</p><p>You are invited to vote in <strong>${esc(args.electionTitle)}</strong>.</p>${renderEmailButton('Open your personal voting link', args.link)}<p style="color:#555">This link works once. Please do not share it.<br>Voting closes: ${esc(closes)}</p>`, args.branding),
  });
  if (error) throw new Error('Email provider rejected the message');
}

/** Throws on failure; the caller keeps the public response generic either way. */
export async function sendPasswordResetEmail(args: { to: string; name: string; link: string }) {  const env = getEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    throw new Error('Email is not configured (RESEND_API_KEY / EMAIL_FROM).');
  }
  const resend = new Resend(env.RESEND_API_KEY);
  const greeting = `Hello ${esc(args.name)},`;
  const { error } = await resend.emails.send({
    from: formatEmailFrom(env),
    to: args.to,
    subject: 'Reset your Ballot Box password',
    text:
      `${args.name ? `Hello ${args.name},` : 'Hello,'}\n\n` +
      `Use this link to set a new password. It expires in 30 minutes and works once:\n${args.link}\n\n` +
      `If you did not request this, you can ignore this email.\n`,
    html:
      `<p>${greeting}</p><p>Use the link below to set a new password.</p>` +
      `<p><a href="${esc(args.link)}">Set a new password</a></p>` +
      `<p style="color:#555">This link expires in 30 minutes and works once. If you did not request it, ignore this email.</p>`,
  });
  if (error) throw new Error('Email provider rejected the message');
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
  const env = getEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    throw new Error('Email is not configured (RESEND_API_KEY / EMAIL_FROM).');
  }
  const resend = new Resend(env.RESEND_API_KEY);
  const greeting = `Hello ${esc(args.name)},`;
  const position = args.position ? ` for ${esc(args.position)}` : '';
  const expires = args.expiresAt.toUTCString();
  const { error } = await resend.emails.send({
    from: formatEmailFrom(env, args.branding?.brandingOrgName ? `${args.branding.brandingOrgName} via Ballot Box` : undefined),
    to: args.to,
    subject: `Consent needed: ${args.electionTitle}`,
    text:
      `Hello ${args.name},\n\n` +
      `You have been nominated${args.position ? ` for ${args.position}` : ''} in "${args.electionTitle}".\n\n` +
      `To appear on the ballot you need to give consent, add a photo and (optionally) a short bio:\n${args.link}\n\n` +
      `This link works once and expires in ${args.hours} hours (${expires}).\n` +
      `If you were not expecting this, you can ignore this email and you will not appear on the ballot.\n`,
    html:
      renderElectionEmailShell(`<p>${greeting}</p><p>You have been nominated${position} in <strong>${esc(args.electionTitle)}</strong>.</p>${renderEmailButton('Review and respond to the nomination', args.link)}<p style="color:#555">This link works once and expires in ${args.hours} hours (${esc(expires)}). If you were not expecting this, ignore this email and you will not appear on the ballot.</p>`, args.branding),
  });
  if (error) throw new Error('Email provider rejected the message');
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
  const env = getEnv();
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    throw new Error('Email is not configured (RESEND_API_KEY / EMAIL_FROM).');
  }
  const resend = new Resend(env.RESEND_API_KEY);
  const greeting = args.name ? `Hello ${esc(args.name)},` : 'Hello,';
  const { error } = await resend.emails.send({
    from: formatEmailFrom(env, args.branding?.brandingOrgName ? `${args.branding.brandingOrgName} via Ballot Box` : undefined),
    to: args.to,
    subject: `Your nomination code: ${args.electionTitle}`,
    text:
      `${args.name ? `Hello ${args.name},` : 'Hello,'}\n\n` +
      `Your code to nominate in "${args.electionTitle}" is:\n\n${args.code}\n\n` +
      `It expires in ${args.minutes} minutes and can be used once.\n` +
      `If you did not request this, you can ignore this email.\n`,
    html:
      renderElectionEmailShell(`<p>${greeting}</p><p>Your code to nominate in <strong>${esc(args.electionTitle)}</strong> is:</p><p style="font-size:28px;letter-spacing:6px;font-weight:700">${esc(args.code)}</p><p style="color:#555">It expires in ${args.minutes} minutes and can be used once. If you did not request it, ignore this email.</p>`, args.branding),
  });
  if (error) throw new Error('Email provider rejected the message');
}
