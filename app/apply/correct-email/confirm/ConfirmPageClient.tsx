"use client";

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { confirmOrganisationApplicationEmailCorrection } from '@/lib/actions/organisation-applications';
import { TOKEN_REGEX } from '@/lib/tokens';

/**
 * Use the server-parsed token when available, and fall back to the browser URL
 * state when an initial Preview request omits the query string. Merely reading
 * the token never redeems it; redemption still requires the explicit form.
 */
export function ConfirmOrganisationApplicationEmailCorrectionClient({ serverToken }: { serverToken?: string }) {
  const searchParams = useSearchParams();
  const candidate = typeof serverToken === 'string' && serverToken.length > 0
    ? serverToken
    : searchParams.get('token');
  const token = typeof candidate === 'string' && TOKEN_REGEX.test(candidate) ? candidate : null;

  if (!token) {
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
