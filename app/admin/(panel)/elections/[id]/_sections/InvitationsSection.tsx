import { and, asc, eq, ilike, or, sql } from 'drizzle-orm';
import { ActionForm } from '@/components/ActionForm';
import { HelpTip } from '@/components/HelpTip';
import { SendingPanel } from '@/components/SendingPanel';
import { StatusBadge } from '@/components/StatusBadge';
import { confirmUnknownDeliveryNotSent, resendInvitation, retryReconciledDelivery, sendInvitations } from '@/lib/actions/invitations';
import { getAdminUser, hasElectionPermission } from '@/lib/authz';
import { getDb, rowsOf } from '@/lib/db/client';
import { messageOutbox, voters, type Election } from '@/lib/db/schema';
import { outboxStats } from '@/lib/messaging/outbox';

export async function InvitationsSection({
  election,
  q = '',
  status = 'all',
  stepParam,
}: {
  election: Election;
  q?: string;
  status?: string;
  stepParam?: string;
}) {
  const id = election.id;
  const currentAdmin = await getAdminUser();
  const canRetryReconciled = !!currentAdmin && await hasElectionPermission(currentAdmin, election, 'election.notifications.manage');
  const conditions = [eq(voters.electionId, id)];
  if (q.trim()) {
    conditions.push(
      or(ilike(voters.name, `%${q.trim()}%`), ilike(voters.email, `%${q.trim()}%`), ilike(voters.phone, `%${q.trim()}%`))!,
    );
  }
  if (status === 'voted') conditions.push(eq(voters.hasVoted, true));
  else if (['pending', 'sent', 'failed', 'exported'].includes(status)) {
    conditions.push(eq(voters.inviteStatus, status as 'pending' | 'sent' | 'failed' | 'exported'));
  }

  const list = await getDb().select().from(voters).where(and(...conditions)).orderBy(asc(voters.email));
  const summary = await getDb()
    .select({ inviteStatus: voters.inviteStatus, hasVoted: voters.hasVoted })
    .from(voters)
    .where(eq(voters.electionId, id));
  const dbNow = rowsOf<{ now: string }>(await getDb().execute(sql`SELECT now() AS now`))[0]?.now;
  const windowEnded = !dbNow || new Date(dbNow) >= election.closesAt;
  const can = (election.status === 'draft' || election.status === 'open') && !windowEnded;
  const count = (s: string) => summary.filter((v) => v.inviteStatus === s && !v.hasVoted).length;
  const waiting = count('pending') + count('failed');

  const unknownRows = await getDb()
    .select({ id: messageOutbox.id, type: messageOutbox.type, channel: messageOutbox.channel, toAddress: messageOutbox.toAddress, createdAt: messageOutbox.createdAt })
    .from(messageOutbox)
    .where(and(eq(messageOutbox.electionId, id), eq(messageOutbox.status, 'unknown'), sql`${messageOutbox.type} <> 'otp'`))
    .orderBy(asc(messageOutbox.createdAt));
  const reconciledRows = await getDb()
    .select({ id: messageOutbox.id, type: messageOutbox.type, channel: messageOutbox.channel, toAddress: messageOutbox.toAddress, createdAt: messageOutbox.createdAt })
    .from(messageOutbox)
     .where(and(eq(messageOutbox.electionId, id), eq(messageOutbox.status, 'failed'), eq(messageOutbox.lastError, 'administrator_confirmed_no_provider_delivery'), sql`${messageOutbox.type} <> 'otp'`))
    .orderBy(asc(messageOutbox.createdAt));
  const stats = await outboxStats(id);
  const queued = stats.filter((r) => r.status === 'queued').reduce((n, r) => n + r.n, 0);
  const unknownDelivery = stats.filter((r) => r.status === 'unknown').reduce((n, r) => n + r.n, 0);
  const queuedLifecycleEmails = stats
    .filter(
      (r) =>
        r.status === 'queued' &&
        r.channel === 'email' &&
        ['election_launched', 'voting_closed', 'results_published'].includes(r.type),
    )
    .reduce((n, r) => n + r.n, 0);

  return (
    <section id="invitations" className="space-y-6 scroll-mt-24">
      {unknownDelivery > 0 && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Delivery outcome needs verification</p>
          <p className="mt-1">{unknownDelivery} message(s) have an unknown delivery outcome. BallotBox has quarantined these messages and will not retry them automatically. A Super Admin can unlock an individual message only after checking the provider logs and confirming that it was not accepted. This action does not send the message.</p>
          {unknownRows.length > 0 && (
            <ul className="mt-3 space-y-2">
              {unknownRows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white/70 p-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{row.type.replaceAll('_', ' ')} · {row.channel}</p>
                    <p className="break-all text-xs">{row.toAddress}</p>
                    <p className="text-xs text-amber-800">Queued {row.createdAt.toLocaleString()}</p>
                  </div>
                  {currentAdmin?.role === 'super_admin' ? (
                    <ActionForm
                      action={confirmUnknownDeliveryNotSent.bind(null, id, row.id)}
                      submitLabel="Confirm not sent"
                      submitClass="btn btn-secondary btn-sm"
                      confirm="Only continue after checking the provider logs and confirming this message was not accepted. This records the reconciliation but does not send the message. Continue?"
                    />
                  ) : (
                    <span className="text-xs font-medium text-amber-900">Super Admin reconciliation required</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {reconciledRows.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800">
          <p className="font-semibold">Verified undelivered messages</p>
          <p className="mt-1">These messages were individually confirmed as not accepted by the provider. Retry only the messages you intend to send.</p>
          <ul className="mt-3 space-y-2">
            {reconciledRows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
                <div className="min-w-0">
                  <p className="font-semibold">{row.type.replaceAll('_', ' ')} · {row.channel}</p>
                  <p className="break-all text-xs">{row.toAddress}</p>
                </div>
                {canRetryReconciled ? (
                  <ActionForm
                    action={retryReconciledDelivery.bind(null, id, row.id)}
                    submitLabel="Queue this message"
                    submitClass="btn btn-secondary btn-sm"
                    confirm="Queue only this message for retry? It will not be sent until the outbox processes it."
                  />
                ) : (
                  <span className="text-xs text-slate-500">Notification permission required to retry</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {can && <SendingPanel electionId={id} queued={queued} />}
      {!can && queuedLifecycleEmails > 0 && <SendingPanel electionId={id} queued={queuedLifecycleEmails} lifecycleOnly />}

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
          {windowEnded
            ? 'The scheduled voting window has ended. New invitations and links cannot be issued.'
            : 'Invitations can only be sent before voting closes.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="card">
            <div className="mb-1 flex items-center gap-2">
              <h2 className="font-bold text-slate-900">Send invitations</h2>
              <HelpTip label="Invitation batches">
                A batch sends invitations to voters still waiting or whose previous message failed using the election’s configured delivery priority.
              </HelpTip>
            </div>
            <p className="mb-4 text-sm text-slate-600">
              Sends in batches so you stay within the provider limit.{' '}
              <strong className="font-semibold text-slate-900">{waiting}</strong> voter(s) waiting.
            </p>
            <ActionForm action={sendInvitations.bind(null, id)} className="flex flex-wrap items-end gap-3" submitLabel="Send batch">
              <div>
                <label htmlFor="batchSize" className="label">
                  Batch size (max 50)
                </label>
                <input id="batchSize" name="batchSize" type="number" min={1} max={50} defaultValue={20} className="input w-28" />
              </div>
            </ActionForm>
          </section>

          <section className="card">
            <div className="mb-1 flex items-center gap-2">
              <h2 className="font-bold text-slate-900">Export links as CSV</h2>
              <HelpTip label="Export voting links">
                The export creates fresh personal links for the selected voters. Re-issuing a link invalidates that voter’s previously sent link.
              </HelpTip>
            </div>
            <p className="mb-4 text-sm text-slate-600">
              Fallback when email/messaging is limited. Exporting generates <strong>new</strong> links; any link previously sent to those voters stops working.
            </p>
            <form method="post" action={`/api/admin/elections/${id}/links`} className="space-y-3">
              <label className="flex min-h-11 items-center gap-3 text-sm text-slate-700">
                <input type="checkbox" name="all" className="h-5 w-5 accent-indigo-700" />
                Include everyone who has not voted (re-issues links already sent)
              </label>
              <button type="submit" className="btn btn-secondary">
                Export links as CSV
              </button>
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
        <h2 className="mb-3 font-bold text-slate-900">Per-voter delivery status</h2>
        <form method="get" data-dirty-ignore="true" className="mb-4 flex flex-wrap items-end gap-3">
          {stepParam && <input type="hidden" name="step" value={stepParam} />}
          <label className="min-w-48 flex-1">
            <span className="label">Search voters</span>
            <input name="q" defaultValue={q} className="input" placeholder="Name, email or phone" />
          </label>
          <label>
            <span className="label">Status</span>
            <select name="status" defaultValue={status} className="input">
              {[
                ['all', 'All'],
                ['pending', 'Pending'],
                ['sent', 'Sent'],
                ['failed', 'Failed'],
                ['exported', 'Exported'],
                ['voted', 'Voted'],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-secondary">Filter</button>
          <p className="text-sm text-slate-600">Showing {list.length} matching voter(s).</p>
        </form>
        {list.length === 0 ? (
          <p className="text-sm text-slate-600">No voters match this filter.</p>
        ) : (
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
                  <td data-label="Email or phone" className="break-all font-medium text-slate-900">
                    {v.email ?? v.phone ?? '—'}
                  </td>
                  <td data-label="Status">
                    {v.hasVoted ? (
                      <span className="badge bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200">
                        Voted
                      </span>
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
        )}
      </section>
    </section>
  );
}
