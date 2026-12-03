import { and, eq } from 'drizzle-orm';
import { AppError } from './app-error';
import type { AdminUser } from './authz';
import { getDb } from './db/client';
import { electionAdmins, options, type Election } from './db/schema';

/** Lower-cased admin-only candidate emails for an election (never shown to voters). */
export async function candidateEmails(electionId: string): Promise<Set<string>> {
  const rows = await getDb().select({ e: options.candidateEmail }).from(options).where(eq(options.electionId, electionId));
  return new Set(rows.map((r) => r.e?.trim().toLowerCase()).filter((e): e is string => !!e));
}

/** 4.1: grants are auto-revoked once an election is closed or published. */
export async function revokeCodeGrants(electionId: string) {
  await getDb()
    .update(electionAdmins)
    .set({ canDistributeAccessCodes: false })
    .where(and(eq(electionAdmins.electionId, electionId), eq(electionAdmins.canDistributeAccessCodes, true)));
}

/**
 * Who may generate / export / send access codes: the super admin, or a manager of THIS election
 * holding the 4.1 grant while the election is draft/open. A candidate in the election never qualifies.
 */
export async function canDistributeCodes(user: AdminUser, election: Pick<Election, 'id' | 'status'>): Promise<boolean> {
  if (election.status !== 'draft' && election.status !== 'open') return false;
  if (user.role === 'super_admin') return true;
  const [row] = await getDb()
    .select({ g: electionAdmins.canDistributeAccessCodes })
    .from(electionAdmins)
    .where(and(eq(electionAdmins.electionId, election.id), eq(electionAdmins.adminId, user.id)))
    .limit(1);
  if (!row?.g) return false;
  return !(await candidateEmails(election.id)).has(user.email.toLowerCase());
}

export async function requireCodeDistributor(user: AdminUser, election: Pick<Election, 'id' | 'status'>) {
  if (!(await canDistributeCodes(user, election))) throw new AppError('You are not allowed to distribute access codes for this election.');
}
