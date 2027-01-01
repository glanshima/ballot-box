import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { checkPasswordToken } from '@/lib/password-tokens';
import { TOKEN_REGEX } from '@/lib/tokens';
import { ResetPageClient } from './ResetPageClient';

export const metadata: Metadata = { title: 'Set a new password', robots: { index: false } };

// Setup/reset links are per-recipient and must never be served from a shared page cache.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token: rawToken } = await searchParams;
  const requestHeaders = await headers();
  const requestId = requestHeaders.get('x-vercel-id') ?? 'unavailable';

  const check = typeof rawToken === 'string' && TOKEN_REGEX.test(rawToken)
    ? await checkPasswordToken(rawToken)
    : 'malformed';

  // Safe diagnostics only: never log the raw token, its hash, or account details.
  // Shape metadata helps identify first-navigation URL/query parsing issues.
  console.info('[password-token] reset page validation', {
    requestId,
    check,
    tokenPresent: typeof rawToken === 'string',
    tokenLength: typeof rawToken === 'string' ? rawToken.length : null,
    tokenHasWhitespace: typeof rawToken === 'string' ? /\\s/.test(rawToken) : null,
    tokenHasUnexpectedCharacters: typeof rawToken === 'string' ? !/^[A-Za-z0-9_-]*$/.test(rawToken) : null,
    deployment: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? 'unknown',
  });

  return <ResetPageClient serverToken={check === 'usable' ? rawToken! : null} />;
}
