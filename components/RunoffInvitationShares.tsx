'use client';

import { useState } from 'react';
import { ShareLinkButton } from './ShareLinkButton';

type Invitation = { name: string; email: string | null; phone: string | null; link: string };

export function RunoffInvitationShares({ electionId, roundId, roundNumber }: { electionId: string; roundId: string; roundNumber: number }) {
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function loadInvitations() {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/elections/${electionId}/runoffs/${roundId}/shares`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load invitation links.');
      setInvitations(data.invitations as Invitation[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load invitation links.');
    } finally {
      setLoading(false);
    }
  }

  if (!invitations) return <div className="mt-3">
    <button type="button" className="btn btn-secondary btn-sm" onClick={loadInvitations} disabled={loading}>
      {loading ? 'Loading invitation links…' : 'Share invitations'}
    </button>
    {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
  </div>;

  return <section className="mt-3 space-y-3" aria-label={`Share runoff round ${roundNumber} invitations`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-slate-700">Share each voter’s personal link. Email, SMS and WhatsApp open a message for you to send.</p>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setInvitations(null)}>Hide links</button>
    </div>
    {invitations.length === 0 ? <p className="text-sm text-slate-600">No eligible voter links are available.</p> : <ul className="space-y-3">
      {invitations.map((invite) => {
        const message = `You are invited to vote in runoff round ${roundNumber}. Use your personal voting link:`;
        const sharedText = `${message}\n${invite.link}`;
        return <li key={invite.link} className="rounded-lg border border-slate-200 p-3">
          <div className="mb-2"><strong>{invite.name}</strong><span className="ml-2 text-sm text-slate-600">{invite.email ?? invite.phone ?? 'No contact details'}</span></div>
          <div className="flex flex-wrap gap-2">
            <ShareLinkButton url={invite.link} title={`Runoff round ${roundNumber}`} message={message} />
            {invite.phone && <>
              <a className="btn btn-secondary btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/${invite.phone.replace(/\D/g, '')}?text=${encodeURIComponent(sharedText)}`}>WhatsApp</a>
              <a className="btn btn-secondary btn-sm" href={`sms:${invite.phone}?body=${encodeURIComponent(sharedText)}`}>SMS</a>
            </>}
            {invite.email && <a className="btn btn-secondary btn-sm" href={`mailto:${invite.email}?subject=${encodeURIComponent(`Runoff round ${roundNumber} voting link`)}&body=${encodeURIComponent(sharedText)}`}>Email</a>}
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}
