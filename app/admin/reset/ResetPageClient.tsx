"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { TOKEN_REGEX } from '@/lib/tokens';
import { ResetForm } from './ResetForm';

/**
 * The server searchParams value is normally authoritative. On a preview request
 * where the query string is transiently omitted by an intermediary, recover it
 * from the browser's original URL instead of immediately declaring the link
 * invalid. Do not rewrite, redirect, or consume the token during this recovery.
 */
export function ResetPageClient({ serverToken }: { serverToken?: string }) {
  const [token, setToken] = useState<string | null>(
    typeof serverToken === 'string' && TOKEN_REGEX.test(serverToken) ? serverToken : null,
  );
  const [checkedBrowserUrl, setCheckedBrowserUrl] = useState(false);

  useEffect(() => {
    if (token) {
      setCheckedBrowserUrl(true);
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const browserToken = params.get('token');
    if (browserToken && TOKEN_REGEX.test(browserToken)) {
      setToken(browserToken);
    }
    setCheckedBrowserUrl(true);
  }, [token]);

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-12">
      <h1 className="mb-2 text-2xl font-bold">Set a new password</h1>
      {token ? (
        <>
          <p className="mb-6 text-sm text-slate-700">This link works once and expires 30 minutes after it was created.</p>
          <ResetForm token={token} />
        </>
      ) : checkedBrowserUrl ? (
        <p className="card text-sm">
          This link is invalid or incomplete. Ask a super admin for a new one, or use the{' '}
          <Link className="text-indigo-800 hover:underline" href="/admin/forgot">forgot password</Link> page.
        </p>
      ) : (
        <p className="card text-sm" role="status">Checking your secure setup link…</p>
      )}
    </main>
  );
}
