"use client";

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { TOKEN_REGEX } from '@/lib/tokens';
import { ResetForm } from './ResetForm';

/**
 * Prefer the server-parsed token, but fall back to Next.js's client URL state.
 * This avoids showing a false invalid-link message if a preview request reaches
 * the page without its query string. Reading the URL does not redeem the token.
 */
export function ResetPageClient({ serverToken }: { serverToken?: string }) {
  const searchParams = useSearchParams();
  const candidate = typeof serverToken === 'string' && serverToken.length > 0
    ? serverToken
    : searchParams.get('token');
  const token = typeof candidate === 'string' && TOKEN_REGEX.test(candidate) ? candidate : null;

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-12">
      <h1 className="mb-2 text-2xl font-bold">Set a new password</h1>
      {token ? (
        <>
          <p className="mb-6 text-sm text-slate-700">This link works once and expires 30 minutes after it was created.</p>
          <ResetForm token={token} />
        </>
      ) : (
        <p className="card text-sm">
          This link is invalid or incomplete. Ask a super admin for a new one, or use the{' '}
          <Link className="text-indigo-800 hover:underline" href="/admin/forgot">forgot password</Link> page.
        </p>
      )}
    </main>
  );
}
