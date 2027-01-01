"use client";

import Link from 'next/link';
import { ResetForm } from './ResetForm';

export function ResetPageClient({ serverToken }: { serverToken: string | null }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-12">
      <h1 className="mb-2 text-2xl font-bold">Set a new password</h1>
      {serverToken ? (
        <>
          <p className="mb-6 text-sm text-slate-700">This link works once and expires 30 minutes after it was created.</p>
          <ResetForm token={serverToken} />
        </>
      ) : (
        <p className="card text-sm">
          This link is invalid, expired, or has already been used. Ask a super admin for a new one, or use the{' '}
          <Link className="text-indigo-800 hover:underline" href="/admin/forgot">forgot password</Link> page.
        </p>
      )}
    </main>
  );
}
