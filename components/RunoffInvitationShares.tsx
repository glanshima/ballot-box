'use client';

import { useState } from 'react';
import { ShareLinkButton } from './ShareLinkButton';
import { mailtoHref } from '@/lib/mailto';

type Invitation = { voterId: string; name: string; email: string | null; phone: string | null; hasVoted: boolean; link: string | null };
type ElectionMailBrand = { title: string; brandingMode: string; organizationName: string | null; organizationEmail: string | null; organizationPhone: string | null; organizationAddress: string | null; organizationWebsite: string | null };

function invitationCsv(rows: (string | null)[][]) {
  const cell = (value: string | null) => {
    let text = value ?? '';
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function RunoffInvitationShares({ electionId, roundId, roundNumber }: { electionId: string; roundId: string; roundNumber: number }) {
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [election, setElection] = useState<ElectionMailBrand | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [scope, setScope] = useState<'unvoted' | 'all' | 'voted'>('unvoted');
  const [selected, setSelected] = useState<string[]>([]);

  async function loadInvitations() {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/elections/${electionId}/runoffs/${roundId}/shares`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load invitation links.');
      setInvitations(data.invitations as Invitation[]);
      setElection(data.election as ElectionMailBrand | null);
      setSelected([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load invitation links.');
    } finally {
      setLoading(false);
    }
  }

  function downloadSelected() {
    if (!invitations) return;
    const chosen = invitations.filter((invite) => selected.includes(invite.voterId) && !invite.hasVoted && invite.link);
    if (!chosen.length) return;
    const csv = invitationCsv([
      ['name', 'email', 'phone', 'voted', 'runoff_link'],
      ...chosen.map((invite) => [invite.name, invite.email, invite.phone, invite.hasVoted ? 'yes' : 'no', invite.link]),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `runoff-round-${roundNumber}-selected-links.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function selectAllUnvoted() {
    if (!invitations) return;
    setSelected(invitations.filter((invite) => !invite.hasVoted).map((invite) => invite.voterId));
    setScope('unvoted');
  }

  if (!invitations) return <div className="mt-3">
    <button type="button" className="btn btn-secondary btn-sm" onClick={loadInvitations} disabled={loading}>
      {loading ? 'Loading invitation links…' : 'Share invitations'}
    </button>
    {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
  </div>;

  return <section className="mt-3 space-y-3" aria-label={`Share runoff round ${roundNumber} invitations`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-slate-700">Each voter has a personal link. Share links individually; don’t post a list of personal links in a group.</p>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setInvitations(null)}>Hide links</button>
    </div>
    {invitations.length === 0 ? <p className="text-sm text-slate-600">No eligible voter links are available.</p> : <>
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 p-3">
        <label className="min-w-40 flex-1"><span className="label">Show</span><select className="input" value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}><option value="unvoted">Not yet voted</option><option value="all">All eligible voters</option><option value="voted">Already voted</option></select></label>
        <button type="button" className="btn btn-secondary btn-sm" onClick={selectAllUnvoted}>Select all not yet voted</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!selected.length} onClick={downloadSelected}>Download selected links ({selected.length})</button>
      </div>
      <p className="text-sm text-slate-600">Bulk download contains personal links for one-to-one delivery. It does not send messages.</p>
      {invitations.filter((invite) => scope === 'all' || (scope === 'voted' ? invite.hasVoted : !invite.hasVoted)).length === 0
        ? <p className="text-sm text-slate-600">No voters match this filter.</p>
        : <ul className="space-y-3">
      {invitations.filter((invite) => scope === 'all' || (scope === 'voted' ? invite.hasVoted : !invite.hasVoted)).map((invite) => {
        const electionTitle = election?.title || 'the election';
        const brandEnabled = election?.brandingMode !== 'none';
        const organizationName = brandEnabled ? election?.organizationName?.trim() : '';
        const contact = brandEnabled ? [
          election?.organizationAddress?.trim() ? `Address: ${election.organizationAddress.trim()}` : '',
          election?.organizationPhone?.trim() ? `Phone: ${election.organizationPhone.trim()}` : '',
          election?.organizationEmail?.trim() ? `Email: ${election.organizationEmail.trim()}` : '',
          election?.organizationWebsite?.trim() ? `Website: ${election.organizationWebsite.trim()}` : '',
        ].filter(Boolean) : [];
        const message = [
          organizationName || 'Ballot Box',
          `You are invited to vote in runoff round ${roundNumber} for ${electionTitle}. Use your personal voting link:`,
          ...contact,
        ].join('\\n');
        const sharedText = `${message}\n${invite.link}`;
        return <li key={invite.link} className="rounded-lg border border-slate-200 p-3">
          <label className="mb-2 flex min-h-11 items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-indigo-700" checked={selected.includes(invite.voterId)} disabled={invite.hasVoted} onChange={(event) => setSelected((current) => event.target.checked ? [...new Set([...current, invite.voterId])] : current.filter((id) => id !== invite.voterId))} /><span><strong>{invite.name}</strong><span className="ml-2 text-sm text-slate-600">{invite.email ?? invite.phone ?? 'No contact details'} · {invite.hasVoted ? 'Voted' : 'Not voted'}</span></span></label>
          {invite.hasVoted || !invite.link ? <p className="text-sm text-slate-600">This voter has already voted; their link is not available to share again.</p> : <div className="flex flex-wrap gap-2">
            <ShareLinkButton url={invite.link} title={`Runoff round ${roundNumber}`} message={message} />
            {invite.phone && <>
              <a className="btn btn-secondary btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/${invite.phone.replace(/\D/g, '')}?text=${encodeURIComponent(sharedText)}`}>WhatsApp</a>
              <a className="btn btn-secondary btn-sm" href={`sms:${invite.phone}?body=${encodeURIComponent(sharedText)}`}>SMS</a>
            </>}
            {invite.email && <a className="btn btn-secondary btn-sm" href={mailtoHref({ to: invite.email, subject: `Runoff voting: ${electionTitle} (Round ${roundNumber})`, message, link: invite.link, organizationName: election?.organizationName, organizationEmail: election?.organizationEmail })}>Email</a>}
          </div>}
        </li>;
      })}
    </ul>}
    </>}
  </section>;
}
