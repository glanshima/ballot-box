
import Link from 'next/link';
import { and, count, eq, inArray } from 'drizzle-orm';
import { StatusBadge } from '@/components/StatusBadge';
import { ElectionWorkspaceNav } from '@/components/ElectionWorkspaceNav';
import { electionMembershipRoleList, hasElectionPermission, isSuper, requireElectionPage } from '@/lib/authz';
import { getDb } from '@/lib/db/client';
import { nominations, nominees, optionSuggestions } from '@/lib/db/schema';
import { getAdminContextLinks, getManagementTabs } from '@/lib/election-setup';
import { getDraftElectionReadiness } from '@/lib/election-setup-data';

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
  const canManagePersonnel = await hasElectionPermission(user, election, 'election.personnel.manage');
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

  let draftSteps: Awaited<ReturnType<typeof getDraftElectionReadiness>>['steps'] | undefined;
  if (election.status === 'draft') {
    const readiness = await getDraftElectionReadiness(election);
    draftSteps = readiness.steps;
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

      <ElectionWorkspaceNav
        base={`/admin/elections/${id}`}
        isDraft={election.status === 'draft'}
        draftSteps={draftSteps}
        managementTabs={getManagementTabs({ election, pendingCount })}
        contextLinks={getAdminContextLinks({ election, superAdmin: isSuper(user), managePersonnel: canManagePersonnel, membershipRoles })}
      />
      {children}
    </div>
  );
}
