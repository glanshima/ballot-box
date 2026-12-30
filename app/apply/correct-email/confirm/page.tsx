import Link from 'next/link';
import { headers } from 'next/headers';
import { ActionForm } from '@/components/ActionForm';
import { confirmOrganisationApplicationEmailCorrection } from '@/lib/actions/organisation-applications';
import { TOKEN_REGEX } from '@/lib/tokens';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Confirm email correction', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function ConfirmOrganisationApplicationEmailCorrectionPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token || !TOKEN_REGEX.test(token)) {
    // Never log the token itself: it is a bearer credential. These metadata
    // fields help distinguish a stripped query string from a malformed link.
    const requestHeaders = await headers();
    const reason = !token ? 'missing_token' : 'malformed_token';
    console.warn('[organisation-application] correction confirmation link rejected', {
      stage: 'confirmation_page_token_validation',
      reason,
      tokenPresent: Boolean(token),
      tokenLength: typeof token === 'string' ? token.length : null,
      tokenCharactersValid: typeof token === 'string' ? /^[A-Za-z0-9_-]+$/.test(token) : false,
      vercelRequestId: requestHeaders.get('x-vercel-id') ?? undefined,
      userAgent: requestHeaders.get('user-agent')?.slice(0, 240) ?? undefined,
      deploymentEnvironment: process.env.VERCEL_ENV ?? 'unknown',
    });
    return <main className="mx-auto max-w-xl px-5 py-16"><h1 className="text-2xl font-bold">Authorisation link is invalid</h1><p className="mt-3 text-slate-600">Request a new correction link or contact BallotBox support.</p><Link className="mt-5 inline-block text-blue-700 underline" href="/apply/correct-email">Return to email correction</Link></main>;
  }
  return <main className="mx-auto max-w-xl px-5 py-16">
    <p className="text-sm font-bold uppercase tracking-wider text-blue-700">Organisation onboarding</p>
    <h1 className="mt-2 text-3xl font-bold">Authorise the official email correction</h1>
    <p className="mt-3 text-slate-600">Confirm that you requested a correction to the organisation&apos;s official email address. Opening this page alone does not consume the link. After confirmation, a new verification link will be sent to the corrected official address.</p>
    <ActionForm action={confirmOrganisationApplicationEmailCorrection} className="mt-6" submitLabel="Confirm email correction">
      <input type="hidden" name="token" value={token}/>
    </ActionForm>
    <Link className="mt-6 inline-block text-sm text-blue-700 underline" href="/">Return to BallotBox</Link>
  </main>;
}
