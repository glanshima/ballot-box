
import Link from 'next/link';
import { and, count, eq, inArray } from 'drizzle-orm';
import { StatusBadge } from '@/components/StatusBadge';
import { TabNav } from '@/components/TabNav';
import { electionMembershipRoleList, isSuper, requireElectionPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { nominations, nominees, optionSuggestions, options, voters } from '@/lib/db/schema';

export default async function ElectionLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, election } = await requireElectionPage(id);
  const membershipRoles = await electionMembershipRoleList(user, id);
  let pendingCount = 0;
  if (election.type === 'poll' && election.nominationMode === 'member') {
    const [row] = await getDb()
      .select({ n: count() })
      .from(optionSuggestions)
      .where(and(eq(optionSuggestions.electionId, id), eq(optionSuggestions.status, 'pending')));
    pendingCount = Number(row?.n ?? 0);
  } else if (election.nominationMode === 'member') {
    const [row] = await getDb()
      .select({ n: count() })
      .from(nominees)
      .where(and(eq(nominees.electionId, id), inArray(nominees.status, ['ready', 'accepted'])));
    pendingCount = Number(row?.n ?? 0);
  } else {
    const [row] = await getDb()
      .select({ n: count() })
      .from(nominations)
      .where(and(eq(nominations.electionId, id), eq(nominations.status, 'pending')));
    pendingCount = Number(row?.n ?? 0);
  }

  const peopleTabs = [
    { href: '/voters', label: 'Voters' },
    ...(election.type === 'candidate' && election.nominationsEnabled ? [{ href: '/nominations', label: 'Nominations', badge: pendingCount }] : election.nominationMode === 'member' && election.nominationsEnabled ? [{ href: '/suggestions', label: 'Suggestions', badge: pendingCount }] : []),
    ...(isSuper(user) || membershipRoles.length > 0 ? [{ href: '/members', label: 'Members' }] : []),
  ];
  const groups = [
    { label: 'Setup', tabs: [{ href: '', label: 'Details' }, { href: '/options', label: 'Options' }, { href: '?section=branding', label: 'Branding' }] },
    { label: 'People', tabs: peopleTabs },
    { label: 'Delivery', tabs: [{ href: '/invitations', label: 'Invitations' }, { href: '/access', label: 'Access' }, ...(election.votingLocation === 'venue_only' ? [{ href: '/venue-screen', label: 'Venue screen' }] : [])] },
    { label: 'Results', tabs: [{ href: '/results', label: 'Results' }, ...(isSuper(user) ? [{ href: '/admins', label: 'Admins' }] : [])] },
  ];
  let draftChecklist: { options: number; voters: number } | undefined;
  if (election.status === 'draft') {
    const [optionCount, voterCount] = await Promise.all([
      getDb().select({ n: count() }).from(options).where(eq(options.electionId, id)),
      getDb().select({ n: count() }).from(voters).where(eq(voters.electionId, id)),
    ]);
    draftChecklist = { options: Number(optionCount[0]?.n ?? 0), voters: Number(voterCount[0]?.n ?? 0) };
  }

  return (
    <div>
      <div className="mb-4">
        <Link
          href="/admin"
          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 transition hover:text-indigo-700"
        >
          <span aria-hidden="true">←</span> All elections
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{election.title}</h1>
          <StatusBadge value={election.status} />
          <StatusBadge value={election.type} />
        </div>
      </div>

      <TabNav base={`/admin/elections/${id}`} groups={groups} draftChecklist={draftChecklist} />
      {children}
    </div>
  );
}
