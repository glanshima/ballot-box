import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { requestOrganisationApplicationEmailCorrection } from '@/lib/actions/organisation-applications';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Correct application email', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default function CorrectOrganisationApplicationEmailPage() {
  return <main className="mx-auto max-w-xl px-5 py-12">
    <Link href="/apply" className="text-sm font-semibold text-blue-700 underline">← Organisation application</Link>
    <h1 className="mt-6 text-3xl font-bold text-slate-900">Correct an application email</h1>
    <p className="mt-3 text-slate-600">If the organisation&apos;s official email was entered incorrectly, provide the application reference and the correct address. To protect the application, BallotBox will send an authorisation link to the applicant contact email already recorded on the application. The correction will not take effect until that link is confirmed.</p>
    <ActionForm action={requestOrganisationApplicationEmailCorrection} submitLabel="Request correction authorisation" className="mt-7 space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <label className="block"><span className="mb-1 block text-sm font-medium">Application reference</span><input name="reference" required maxLength={24} placeholder="BB-ORG-2026-123456" className="w-full rounded-lg border border-slate-300 px-3 py-2"/></label>
      <label className="block"><span className="mb-1 block text-sm font-medium">Correct official email address</span><input name="correctedEmail" type="email" required maxLength={254} className="w-full rounded-lg border border-slate-300 px-3 py-2"/></label>
      <p className="text-xs text-slate-500">This process is available only before the official email has been verified. The applicant contact email may be the same as the corrected official email. BallotBox will send an authorisation link to the recorded applicant contact, then send a separate fresh verification link to the corrected official email.</p>
    </ActionForm>
  </main>;
}
