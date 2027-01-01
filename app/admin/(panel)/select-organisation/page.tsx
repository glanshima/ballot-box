export const metadata = { title: 'Select organisation' };

export default function SelectOrganisationPage() {
  return <section className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
    <h1 className="text-lg font-semibold text-slate-900">Select an organisation</h1>
    <p className="mt-2 text-sm leading-6 text-slate-600">Your administrator account is assigned to more than one organisation. Use the organisation selector in the header, choose the organisation you want to work in, and confirm by entering its exact organisation ID. You cannot continue to the monitoring dashboard until an organisation has been selected.</p>
  </section>;
}
