"use client";

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { TOKEN_REGEX } from '@/lib/tokens';
import { ResetForm } from './ResetForm';

/**
 * Email clients and preview proxies can occasionally deliver an incomplete
 * server-side query value on the first navigation. Prefer a valid server value,
 * but independently validate and fall back to the browser URL value whenever
 * the server value is missing OR malformed. Merely reading either value never
 * redeems or changes the one-time token.
 */
export function ResetPageClient({ serverToken }: { serverToken?: string }) {
  const searchParams = useSearchParams();

  const validServerToken = typeof serverToken === 'string' && TOKEN_REGEX.test(serverToken)
    ? serverToken
    : null;
  const browserToken = searchParams.get('token');
  const validBrowserToken = browserToken && TOKEN_REGEX.test(browserToken)
    ? browserToken
    : null;
  const token = validServerToken ?? validBrowserToken;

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
