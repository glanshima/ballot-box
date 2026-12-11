type MailtoOptions = {
  to?: string | null;
  subject: string;
  message: string;
  link?: string | null;
  organizationName?: string | null;
  organizationEmail?: string | null;
};

/** Build a plain-text email draft with a concise branded sign-off. */
export function mailtoHref({ to, subject, message, link, organizationName, organizationEmail }: MailtoOptions) {
  const body = [
    message.trim(),
    link?.trim(),
    '',
    organizationName?.trim() || 'BallotBox',
    organizationEmail?.trim() ? `Contact: ${organizationEmail.trim()}` : '',
  ].filter((line, index, lines) => line || (index > 0 && lines[index - 1] !== '')).join('\n');
  const recipient = to?.trim() || '';
  return `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
