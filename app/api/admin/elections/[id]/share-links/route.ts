import { NextResponse } from 'next/server';
import { requireElectionAction } from '@/lib/authz';
import { logAudit } from '@/lib/audit';
import { appUrl } from '@/lib/env';
import { decrypt } from '@/lib/crypto';
import { nominationLinkAvailability } from '@/lib/public-link-state';

export const dynamic = 'force-dynamic';
const labels = { announcement: 'Election announcement', voting: 'General voting link', nomination: 'Nomination link', contestants: 'Contestant information', results: 'Published results', outcome: 'Election outcome' } as const;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { user, election } = await requireElectionAction(id);
    const enabled = election.sharingCategories ?? {};
    const items = [];
    for (const [category, title] of Object.entries(labels) as [keyof typeof labels, string][]) {
      if (enabled[category] !== true) continue;
      let url: string | null = null;
      if (category === 'voting' && election.sharedVotingEnabled && election.publicVoteTokenEnc) url = `${appUrl()}/vote/s/${decrypt(election.publicVoteTokenEnc)}`;
      if (category === 'nomination' && nominationLinkAvailability(election) === 'available') url = `${appUrl()}/nominate/${id}`;
      if ((category === 'results' || category === 'outcome') && election.status === 'published' && election.resultsPublic) url = `${appUrl()}/results/${id}?view=${category}`;
      if (category === 'contestants') url = `${appUrl()}/election/${id}?view=contestants`;
      if (category === 'announcement') url = `${appUrl()}/election/${id}`;
      if (url) {
        const brandingEnabled = election.brandingMode !== 'none';
        const orgName = brandingEnabled ? election.brandingOrgName?.trim() : '';
        const contact = brandingEnabled ? [
          election.brandingOrgAddress?.trim() ? `Address: ${election.brandingOrgAddress.trim()}` : '',
          election.brandingOrgPhone?.trim() ? `Phone: ${election.brandingOrgPhone.trim()}` : '',
          election.brandingOrgEmail?.trim() ? `Email: ${election.brandingOrgEmail.trim()}` : '',
          election.brandingOrgWebsite?.trim() ? `Website: ${election.brandingOrgWebsite.trim()}` : '',
        ].filter(Boolean) : [];
        const message = [
          orgName || 'Ballot Box',
          election.title,
          election.description?.trim(),
          title,
          ...contact,
        ].filter((line): line is string => !!line).join('\\n');
        items.push({ category, title, url, message });
      }
    }
    await logAudit({ actor: user.email, action: 'sharing.links.view', electionId: id, meta: { categories: items.map((i) => i.category) } });
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Sharing is unavailable.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { user, election } = await requireElectionAction(id);
    const body = await request.json() as { category?: string; event?: string };
    const validCategory = Object.hasOwn(election.sharingCategories ?? {}, body.category ?? '') && election.sharingCategories?.[body.category ?? ''] === true;
    if (!validCategory || !['copy', 'share', 'qr'].includes(body.event ?? '')) return NextResponse.json({ error: 'Invalid share event.' }, { status: 400 });
    await logAudit({ actor: user.email, action: `sharing.${body.event}`, electionId: id, meta: { category: body.category } });
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Sharing is unavailable.' }, { status: 403 });
  }
}
