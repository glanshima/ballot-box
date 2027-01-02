import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { confirmOrganisationApplicationEmail } from '@/lib/actions/organisation-applications';
import { TOKEN_REGEX } from '@/lib/tokens';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Verify organisation email', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function VerifyOrganisationApplication({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token || !TOKEN_REGEX.test(token)) return <main className="mx-auto max-w-xl px-5 py-16"><h1 className="text-2xl font-bold">Verification link is invalid</h1><p className="mt-3 text-slate-600">Request help through BallotBox support if you still need assistance.</p><Link className="mt-5 inline-block text-blue-700 underline" href="/">Return to BallotBox</Link></main>;
  return <main className="mx-auto max-w-xl px-5 py-16">
    <p className="text-sm font-bold uppercase tracking-wider text-blue-700">Organisation onboarding</p>
    <h1 className="mt-2 text-3xl font-bold">Verify the organisation&apos;s official email</h1>
    <p className="mt-3 text-slate-600">Select the button below to confirm that you can access the organisation&apos;s official email inbox. Opening this page alone does not consume the verification link.</p>
    <ActionForm action={confirmOrganisationApplicationEmail} className="mt-6" submitLabel="Verify official email">
      <input type="hidden" name="token" value={token}/>
    </ActionForm>
    <Link className="mt-6 inline-block text-sm text-blue-700 underline" href="/">Return to BallotBox</Link>
  </main>;
}
