import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { submitOrganisationApplication } from '@/lib/actions/organisation-applications';

export const metadata: Metadata = { title: 'Apply for an organisation account', description: 'Submit an application to use BallotBox for your organisation.' };

export default function ApplyPage() {
  return <main className="mx-auto max-w-4xl px-5 py-10 sm:py-14">
    <Link href="/" className="text-sm font-semibold text-blue-700 underline">← BallotBox home</Link><p className="mt-3 text-sm text-slate-600">Already submitted an application with an incorrect official email? <Link href="/apply/correct-email" className="font-semibold text-blue-700 underline">Request an email correction</Link>.</p>
    <header className="mt-6"><p className="text-sm font-bold uppercase tracking-wider text-blue-700">Organisation onboarding</p><h1 className="mt-2 text-3xl font-bold text-slate-900 sm:text-4xl">Apply to use BallotBox</h1><p className="mt-3 max-w-2xl text-slate-600">Tell us about your organisation and the people responsible for the application. We will verify the organisation&apos;s official email before the application can enter review. Submitting this form does not create an organisation or administrator account.</p></header>
    <ActionForm action={submitOrganisationApplication} submitLabel="Submit application" className="mt-8 space-y-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8" resetOnSuccess>
      <section className="space-y-4"><h2 className="text-lg font-bold">Organisation details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Organisation name" name="organisationName" required maxLength={160}/>
          <Field label="Organisation type" name="organisationType" required maxLength={100} placeholder="Association, cooperative, union…"/>
          <Field label="Country" name="country" required maxLength={100} defaultValue="Nigeria"/>
          <Field label="State / region" name="state" required maxLength={100}/>
          <Field label="Official email" name="officialEmail" type="email" required maxLength={254}/>
          <Field label="Official phone" name="officialPhone" type="tel" required maxLength={40}/>
          <Field label="Website (optional)" name="website" type="url" maxLength={200} placeholder="https://example.org"/>
        </div>
        <label className="block"><span className="mb-1 block text-sm font-medium">Organisation address</span><textarea name="address" required minLength={5} maxLength={300} rows={2} className="w-full rounded-lg border border-slate-300 px-3 py-2"/></label>
      </section>
      <section className="space-y-4 border-t border-slate-100 pt-6"><h2 className="text-lg font-bold">Applicant contact</h2><div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" name="applicantName" required maxLength={120}/><Field label="Position / title" name="applicantTitle" required maxLength={100}/>
        <Field label="Email" name="applicantEmail" type="email" required maxLength={254}/><Field label="Phone" name="applicantPhone" type="tel" required maxLength={40}/>
      </div></section>
      <section className="space-y-4 border-t border-slate-100 pt-6"><h2 className="text-lg font-bold">Designated System Administrator</h2><p className="text-sm text-slate-600">This person may be invited if the application is approved. No account is created at this stage.</p><div className="grid gap-4 sm:grid-cols-2"><Field label="Full name" name="designatedAdminName" required maxLength={120}/><Field label="Email" name="designatedAdminEmail" type="email" required maxLength={254}/></div></section>
      <section className="space-y-3 border-t border-slate-100 pt-6"><h2 className="text-lg font-bold">Intended use</h2><label className="block"><span className="mb-1 block text-sm font-medium">Briefly explain how your organisation intends to use BallotBox</span><textarea name="intendedUse" required minLength={20} maxLength={2000} rows={5} className="w-full rounded-lg border border-slate-300 px-3 py-2"/></label></section>
      <div className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden" aria-hidden="true"><label>Leave this field empty<input name="websiteTrap" tabIndex={-1} autoComplete="off"/></label></div>
      <label className="flex items-start gap-3 border-t border-slate-100 pt-5 text-sm"><input type="checkbox" name="authorityConfirmed" required className="mt-1"/><span>I confirm that I am authorised to submit this application on behalf of the organisation and that the information provided is accurate.</span></label>
      <p className="text-xs text-slate-500">Your official email must be verified using a one-time link sent after submission. The verification link expires after 30 minutes. Application status access expires after 30 days.</p>
    </ActionForm>
  </main>;
}

function Field({ label, name, type = 'text', required = false, maxLength, placeholder, defaultValue }: { label: string; name: string; type?: string; required?: boolean; maxLength: number; placeholder?: string; defaultValue?: string }) {
  return <label className="block"><span className="mb-1 block text-sm font-medium">{label}</span><input className="w-full rounded-lg border border-slate-300 px-3 py-2" name={name} type={type} required={required} maxLength={maxLength} placeholder={placeholder} defaultValue={defaultValue}/></label>;
}
