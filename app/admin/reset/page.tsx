import { Suspense } from 'react';
import type { Metadata } from 'next';
import { ResetPageClient } from './ResetPageClient';

export const metadata: Metadata = { title: 'Set a new password', robots: { index: false } };

// Setup/reset links are per-recipient and must never be served from a shared page cache.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <Suspense fallback={
      <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-12">
        <h1 className="mb-2 text-2xl font-bold">Set a new password</h1>
        <p className="card text-sm" role="status">Checking your secure setup link…</p>
      </main>
    }>
      <ResetPageClient serverToken={token} />
    </Suspense>
  );
}
