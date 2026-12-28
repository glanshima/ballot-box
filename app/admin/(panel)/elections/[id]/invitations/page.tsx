
import { and, asc, eq, ilike, or, sql } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { resendInvitation, sendInvitations } from '@/lib/actions/invitations';
import { SendingPanel } from '@/components/SendingPanel';
import { requireElectionPage } from '@/lib/authz';
import { getDb, rowsOf } from '@/lib/db/client';
import { voters } from '@/lib/db/schema';
import { outboxStats } from '@/lib/messaging/outbox';
import { HelpTip } from '@/components/HelpTip';
import { redirectDraftElection } from '@/lib/election-setup-redirect';

export const metadata = { title: 'Invitations' };
export const maxDuration = 60; // a batch of emails is sent sequentially (provider rate limit)

export default async function InvitationsTab({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; status?: string }> }) {
  const { id } = await params;
  const { q = '', status = 'all' } = await searchParams;
  const { election } = await requireElectionPage(id, 'election.notifications.manage');
  redirectDraftElection(election.status, id, 4);
  const conditions = [eq(voters.electionId, id)];
  if (q.trim()) conditions.push(or(ilike(voters.name, `%${q.trim()}%`), ilike(voters.email, `%${q.trim()}%`), ilike(voters.phone, `%${q.trim()}%`))!);
  if (status === 'voted') conditions.push(eq(voters.hasVoted, true));
  else if (['pending', 'sent', 'failed', 'exported'].includes(status)) conditions.push(eq(voters.inviteStatus, status as 'pending' | 'sent' | 'failed' | 'exported'));
  const list = await getDb().select().from(voters).where(and(...conditions)).orderBy(asc(voters.email));
  const summary = await getDb().select({ inviteStatus: voters.inviteStatus, hasVoted: voters.hasVoted }).from(voters).where(eq(voters.electionId, id));
  const dbNow = rowsOf<{ now: string }>(await getDb().execute(sql`SELECT now() AS now`))[0]?.now;
  const windowEnded = !dbNow || new Date(dbNow) >= election.closesAt;
  const can = (election.status === 'draft' || election.status === 'open') && !windowEnded;
  const count = (s: string) => summary.filter((v) => v.inviteStatus === s && !v.hasVoted).length;
  const waiting = count('pending') + count('failed');

  const stats = await outboxStats(id);
  const queued = stats.filter((r) => r.status === 'queued').reduce((n, r) => n + r.n, 0);
  const queuedLifecycleEmails = stats.filter((r) => r.status === 'queued' && r.channel === 'email' && ['election_launched', 'voting_closed', 'results_published'].includes(r.type)).reduce((n, r) => n + r.n, 0);

  return (
    <div className="space-y-6">
      {can && <SendingPanel electionId={id} queued={queued} />}
      {!can && queuedLifecycleEmails > 0 && <SendingPanel electionId={id} queued={queuedLifecycleEmails} lifecycleOnly />}
      <div className="flex items-center gap-2"><p className="hint">Invitation status counts</p><HelpTip label="Invitation delivery statuses">Pending means no successful send is recorded; Sent means the provider accepted the message, not that the voter opened it; Failed needs investigation or a resend; Exported means a fresh voting link was generated for download. A voter who has voted is shown as Voted regardless of invitation status.</HelpTip></div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(['pending', 'sent', 'failed', 'exported'] as const).map((s) => (
          <div key={s} className="card !p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{s}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{count(s)}</p>
          </div>
        ))}
      </div>

      {!can ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          {windowEnded ? 'The scheduled voting window has ended. New invitations and links cannot be issued.' : 'Invitations can only be sent before voting closes.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="card">
            <div className="mb-1 flex items-center gap-2"><h2 className="font-bold text-slate-900">Send invitations by email</h2><HelpTip label="Invitation batches">A batch sends invitations to voters still waiting or whose previous message failed. Choose a batch size up to 50; messages are queued and sent using the configured email provider.</HelpTip></div>
            <p className="mb-4 text-sm text-slate-600">
              Sends in batches so you stay within the email free tier.{' '}
              <strong className="font-semibold text-slate-900">{waiting}</strong> voter(s) waiting.
            </p>
            <ActionForm action={sendInvitations.bind(null, id)} className="flex flex-wrap items-end gap-3" submitLabel="Send batch">
              <div>
                <label htmlFor="batchSize" className="label">Batch size (max 50)</label>
                <input id="batchSize" name="batchSize" type="number" min={1} max={50} defaultValue={20} className="input w-28" />
              </div>
            </ActionForm>
          </section>

          <section className="card">
            <div className="mb-1 flex items-center gap-2"><h2 className="font-bold text-slate-900">Export links as CSV</h2><HelpTip label="Export voting links">The export creates fresh personal links for the selected voters. Re-issuing a link invalidates that voter’s previously sent link; the warning above remains the authoritative notice.</HelpTip></div>
            <p className="mb-4 text-sm text-slate-600">
              Fallback when email is limited. Exporting generates <strong>new</strong> links; any link previously sent to those voters stops working.
            </p>
            <form method="post" action={`/api/admin/elections/${id}/links`} className="space-y-3">
              <label className="flex min-h-11 items-center gap-3 text-sm text-slate-700">
                <input type="checkbox" name="all" className="h-5 w-5 accent-indigo-700" />
                Include everyone who has not voted (re-issues links already sent)
              </label>
              <button type="submit" className="btn btn-secondary">Export links as CSV</button>
            </form>
          </section>
        </div>
      )}

      <section className="card flex flex-wrap items-center justify-between gap-3 !py-3">
        <div className="min-w-0 flex-1 text-xs">
          <span className="font-semibold text-slate-500">Status report (PDF): </span>
          <span className="font-medium text-slate-800">
            Names, emails, invite status and whether each voter has voted. It never contains voting links or tokens.
          </span>
        </div>
        <a className="btn btn-secondary btn-sm" href={`/api/admin/elections/${id}/invitations-pdf`}>
          Download PDF
        </a>
      </section>

      <section className="card">
        <h2 className="mb-3 font-bold text-slate-900">Per-voter status</h2>
        <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
          <label className="min-w-48 flex-1"><span className="label">Search voters</span><input name="q" defaultValue={q} className="input" placeholder="Name, email or phone" /></label>
          <label><span className="label">Status</span><select name="status" defaultValue={status} className="input">{[['all', 'All'], ['pending', 'Pending'], ['sent', 'Sent'], ['failed', 'Failed'], ['exported', 'Exported'], ['voted', 'Voted']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <button className="btn btn-secondary">Filter</button>
          <p className="text-sm text-slate-600">Showing {list.length} matching voter(s).</p>
        </form>
        <table className="stack-table text-left">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-3">Email or phone</th>
              <th className="py-2.5 pr-3">Status</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((v) => (
              <tr key={v.id} className="hover:bg-slate-50/70">
                <td data-label="Email or phone" className="break-all font-medium text-slate-900">{v.email ?? v.phone ?? '—'}</td>
                <td data-label="Status">
                  {v.hasVoted ? (
                    <span className="badge bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200">Voted</span>
                  ) : (
                    <StatusBadge value={v.inviteStatus} />
                  )}
                </td>
                <td data-label="Actions" className="text-right">
                  {can && !v.hasVoted && (
                    <ActionForm
                      action={resendInvitation.bind(null, id, v.id)}
                      submitLabel="Re-send"
                      submitClass="btn btn-secondary btn-sm"
                      confirm="Re-send? The voter's previous link will stop working."
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
