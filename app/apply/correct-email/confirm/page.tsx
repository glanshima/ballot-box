import { Suspense } from 'react';
import type { Metadata } from 'next';
import { ConfirmOrganisationApplicationEmailCorrectionClient } from './ConfirmPageClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const metadata: Metadata = { title: 'Confirm email correction', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function ConfirmOrganisationApplicationEmailCorrectionPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <Suspense fallback={<main className="mx-auto max-w-xl px-5 py-16"><h1 className="text-2xl font-bold">Checking authorisation link…</h1></main>}>
      <ConfirmOrganisationApplicationEmailCorrectionClient serverToken={token} />
    </Suspense>
  );
}
