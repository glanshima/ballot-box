import Link from 'next/link';
import { requireAdminPage } from '@/lib/authz';
import type { ElectionPermission } from '@/lib/permissions';

const permissionLabels: Partial<Record<ElectionPermission, string>> = {
  'election.notifications.manage': 'manage election access and sharing settings',
  'election.nominations.manage': 'review and manage nominations',
  'election.register.view': 'view the voter register',
  'election.register.manage': 'manage the voter register',
  'election.results.view': 'view election results',
  'election.personnel.manage': 'manage election personnel',
};

export default async function AccessDeniedPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string; permission?: string }>;
}) {
  await requireAdminPage();
  const params = await searchParams;
  const reason = params.reason === 'assignment' ? 'assignment' : 'permission';
  const permission = params.permission as ElectionPermission | undefined;
  const task = permission ? permissionLabels[permission] : undefined;

  return (
    <section className="mx-auto max-w-xl rounded-xl border border-amber-200 bg-white p-6 shadow-sm">
      <p className="text-sm font-semibold uppercase tracking-wide text-amber-700">Access restricted</p>
      <h1 className="mt-2 text-2xl font-bold text-slate-950">
        {reason === 'assignment' ? 'This election is not assigned to your account' : 'You do not have permission to open this page'}
      </h1>
      <p className="mt-3 text-sm leading-6 text-slate-700">
        {reason === 'assignment'
          ? 'Your account does not currently have an active assignment for this election. Ask the organisation System Admin or election administrator to check your assignment.'
          : task
            ? `Your role does not currently include permission to ${task}. Ask the organisation System Admin or election administrator to review your access.`
            : 'Your current role does not include the permission required for this page. Ask the organisation System Admin or election administrator to review your access.'}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/admin" className="btn btn-primary">Return to dashboard</Link>
        <Link href="/admin" className="btn btn-secondary">Back to elections</Link>
      </div>
    </section>
  );
}
