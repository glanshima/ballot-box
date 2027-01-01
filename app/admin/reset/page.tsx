import type { Metadata } from 'next';
import { isPasswordTokenUsable } from '@/lib/password-tokens';
import { TOKEN_REGEX } from '@/lib/tokens';
import { ResetPageClient } from './ResetPageClient';

export const metadata: Metadata = { title: 'Set a new password', robots: { index: false } };

// Setup/reset links are per-recipient and must never be served from a shared page cache.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token: rawToken } = await searchParams;
  const token = typeof rawToken === 'string' && TOKEN_REGEX.test(rawToken)
    && await isPasswordTokenUsable(rawToken)
    ? rawToken
    : null;

  return <ResetPageClient serverToken={token} />;
}
