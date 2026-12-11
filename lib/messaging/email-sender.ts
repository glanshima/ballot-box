export type ParsedEmailSender = { name: string; email: string };

/** Normalize the configured sender into a predictable display name + verified mailbox. */
export function parseEmailSender(env: Record<string, string | undefined> = process.env, displayName?: string): ParsedEmailSender {
  const configured = (env.EMAIL_FROM ?? '').trim();
  const match = configured.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);
  const email = (match?.[2] ?? configured).trim();
  const configuredName = match?.[1]?.replace(/^["']|["']$/g, '').trim();
  const name = (displayName?.trim() || env.EMAIL_FROM_NAME?.trim() || configuredName || 'Ballot Box').trim();
  if (!email || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(email)) {
    throw new Error('EMAIL_FROM must contain a valid sender email address.');
  }
  if (!name || name.length > 100 || /[\r\n<>]/.test(name)) {
    throw new Error('EMAIL_FROM_NAME must be a plain display name.');
  }
  return { name, email };
}

export function formatEmailFrom(env: Record<string, string | undefined> = process.env, displayName?: string): string {
  const sender = parseEmailSender(env, displayName);
  return `${sender.name} <${sender.email}>`;
}
