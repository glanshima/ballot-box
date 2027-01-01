import { sql } from 'drizzle-orm';
import { getDb, rowsOf } from '@/lib/db/client';
import { hasPlatformPermission, type AdminUser } from '@/lib/authz';
import { AppError } from '@/lib/action-utils';
import { adminOrganisationAssignments } from '@/lib/db/schema';
import { CLOSING_SOON_MINUTES, MONITORING_PAGE_SIZE } from '@/lib/monitoring-config';

export type MonitoringStatus = 'scheduled' | 'live' | 'draft' | 'closed' | 'published';
export type MonitoringFilters = {
  status?: string;
  type?: 'candidate' | 'poll';
  q?: string;
  manager?: string;
  opensFrom?: string;
  closesTo?: string;
  turnoutMin?: number;
  turnoutMax?: number;
  attention?: boolean;
  page?: number;
  organisationId?: string;
};

export type MonitoringElection = {
  id: string;
  title: string;
  type: 'candidate' | 'poll';
  status: MonitoringStatus;
  storedStatus: string;
  timezone: string;
  opensAt: string;
  closesAt: string;
  createdAt: string;
  eligible: number;
  participated: number;
  turnout: number;
  optionCount: number;
  ballotCount: number;
  managers: string;
  resultState: string;
  attention: string | null;
};

export type MonitoringSnapshot = {
  serverNow: string;
  refreshedAt: string;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  elections: MonitoringElection[];
  summary: { total: number; scheduled: number; live: number; draft: number; closed: number; published: number; attention: number; noVotes: number; eligibleEntries: number; participatedEntries: number };
  managers: { id: string; name: string }[];
};

const phase = sql`CASE
  WHEN e.status = 'open' AND now() >= e.closes_at THEN 'closed'
  WHEN e.status = 'open' AND now() < e.opens_at THEN 'scheduled'
  WHEN e.status = 'open' THEN 'live'
  ELSE e.status
END`;
const voterJoin = sql`LEFT JOIN (
  SELECT election_id, count(*)::int AS eligible, count(*) FILTER (WHERE has_voted)::int AS participated
  FROM voters GROUP BY election_id
) v ON v.election_id = e.id`;
const optionJoin = sql`LEFT JOIN (
  SELECT election_id, count(*)::int AS option_count FROM options GROUP BY election_id
) o ON o.election_id = e.id`;
const ballotJoin = sql`LEFT JOIN (
  SELECT election_id, count(*)::int AS ballot_count FROM ballots WHERE runoff_round_id IS NULL GROUP BY election_id
) b ON b.election_id = e.id`;
const managerJoin = sql`LEFT JOIN (
  SELECT ea.election_id, string_agg(a.name, ', ' ORDER BY a.name) AS managers
  FROM election_admins ea
  JOIN admins a ON a.id = ea.admin_id AND a.is_active = true AND a.account_status = 'active'
  JOIN elections managed_election ON managed_election.id = ea.election_id
  JOIN admin_organisation_assignments manager_assignment
    ON manager_assignment.admin_id = ea.admin_id
    AND manager_assignment.organisation_id = managed_election.organisation_id
    AND manager_assignment.role = ea.assigned_role
    AND manager_assignment.status = 'active'
    AND manager_assignment.effective_at <= now()
    AND (manager_assignment.expires_at IS NULL OR manager_assignment.expires_at > now())
  WHERE ea.status = 'active' AND ea.effective_at <= now() AND (ea.expires_at IS NULL OR ea.expires_at > now())
  GROUP BY ea.election_id
) m ON m.election_id = e.id`;

function validDate(value: string | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const result = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(result.getTime()) ? null : result;
}

function predicates(user: AdminUser, filters: MonitoringFilters, includeStatus = true) {
  const organisationScope = sql`e.organisation_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM admin_organisation_assignments scope_oa
    JOIN organisations scope_org ON scope_org.id = scope_oa.organisation_id AND scope_org.status = 'active'
    WHERE scope_oa.admin_id = ${user.id} AND scope_oa.organisation_id = e.organisation_id
      AND scope_oa.role = 'system_admin' AND scope_oa.status = 'active' AND scope_oa.effective_at <= now()
      AND (scope_oa.expires_at IS NULL OR scope_oa.expires_at > now())
  )`;
  const electionScope = sql`e.organisation_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM admin_organisation_assignments scope_oa
    JOIN organisations scope_org ON scope_org.id = scope_oa.organisation_id AND scope_org.status = 'active'
    JOIN election_admins scope_ea ON scope_ea.admin_id = scope_oa.admin_id
      AND scope_ea.assigned_role = scope_oa.role AND scope_ea.election_id = e.id
    WHERE scope_oa.admin_id = ${user.id} AND scope_oa.organisation_id = e.organisation_id
      AND scope_oa.role IN ('election_manager','assistant_election_manager')
      AND scope_oa.status = 'active' AND scope_oa.effective_at <= now()
      AND (scope_oa.expires_at IS NULL OR scope_oa.expires_at > now())
      AND scope_ea.status = 'active' AND scope_ea.effective_at <= now()
      AND (scope_ea.expires_at IS NULL OR scope_ea.expires_at > now())
  )`;
  const list = [user.role === 'super_admin' || user.role === 'platform_staff' ? sql`true` : sql`(${organisationScope} OR ${electionScope})`];
  if (filters.organisationId) list.push(sql`e.organisation_id = ${filters.organisationId}::uuid`);
  if (filters.type) list.push(sql`e.type = ${filters.type}`);
  if (filters.q?.trim()) {
    const term = `%${filters.q.trim().slice(0, 100)}%`;
    list.push(sql`(e.title ILIKE ${term} OR e.id::text ILIKE ${term})`);
  }
  if (filters.manager && /^[0-9a-f-]{36}$/i.test(filters.manager)) {
    list.push(sql`EXISTS (SELECT 1 FROM election_admins filter_ea WHERE filter_ea.election_id = e.id AND filter_ea.admin_id = ${filters.manager})`);
  }
  const opensFrom = validDate(filters.opensFrom);
  const closesTo = validDate(filters.closesTo);
  if (opensFrom) list.push(sql`e.opens_at >= ${opensFrom}`);
  if (closesTo) list.push(sql`e.closes_at < ${new Date(closesTo.getTime() + 86_400_000)}`);
  const rate = sql`CASE WHEN coalesce(v.eligible, 0) = 0 THEN 0 ELSE (coalesce(v.participated, 0)::numeric * 100 / v.eligible) END`;
  if (filters.turnoutMin !== undefined && Number.isFinite(filters.turnoutMin)) list.push(sql`${rate} >= ${Math.max(0, Math.min(100, filters.turnoutMin))}`);
  if (filters.turnoutMax !== undefined && Number.isFinite(filters.turnoutMax)) list.push(sql`${rate} <= ${Math.max(0, Math.min(100, filters.turnoutMax))}`);
  if (includeStatus && filters.status && filters.status !== 'all') list.push(sql`${phase} = ${filters.status}`);
  if (filters.attention) list.push(sql`(
    coalesce(v.eligible, 0) = 0 OR
    (e.type = 'candidate' AND coalesce(o.option_count, 0) = 0) OR
    (${phase} = 'closed' AND coalesce(b.ballot_count, 0) = 0) OR
    (e.status = 'open' AND now() >= e.closes_at) OR
    (${phase} = 'live' AND e.closes_at <= now() + (${CLOSING_SOON_MINUTES} * interval '1 minute'))
  )`);
  return sql.join(list, sql` AND `);
}

export async function getMonitoringSnapshot(user: AdminUser, filters: MonitoringFilters = {}): Promise<MonitoringSnapshot> {
  const platformElectionAccess = user.role === 'platform_staff' && await hasPlatformPermission(user, 'platform.elections.view');
  if (user.role === 'platform_staff' && !platformElectionAccess) {
    const now = new Date();
    const hasOrganisationAssignment = (await getDb().select({ adminId: adminOrganisationAssignments.adminId })
      .from(adminOrganisationAssignments)
      .where(sql`admin_id = ${user.id}::uuid AND status = 'active' AND effective_at <= ${now} AND (expires_at IS NULL OR expires_at > ${now})`).limit(1)).length > 0;
    if (!hasOrganisationAssignment) throw new AppError('You do not have permission to view platform elections.');
  }
  const db = getDb();
  const pageSize = MONITORING_PAGE_SIZE;
  const page = Math.max(1, Math.min(10_000, Math.floor(filters.page ?? 1)));
  const scopeUser: AdminUser = user.role === 'platform_staff' && !platformElectionAccess ? { ...user, role: 'system_admin' } : user;
  const summaryResult = await db.execute(sql`
    SELECT now() AS server_now, count(*)::int AS total,
      count(*) FILTER (WHERE ${phase} = 'scheduled')::int AS scheduled,
      count(*) FILTER (WHERE ${phase} = 'live')::int AS live,
      count(*) FILTER (WHERE ${phase} = 'draft')::int AS draft,
      count(*) FILTER (WHERE ${phase} = 'closed')::int AS closed,
      count(*) FILTER (WHERE ${phase} = 'published')::int AS published,
      count(*) FILTER (WHERE coalesce(v.eligible,0) = 0 OR (e.type = 'candidate' AND coalesce(o.option_count,0) = 0) OR (${phase} = 'closed' AND coalesce(b.ballot_count,0) = 0) OR (e.status = 'open' AND now() >= e.closes_at) OR (${phase} = 'live' AND e.closes_at <= now() + (${CLOSING_SOON_MINUTES} * interval '1 minute')))::int AS attention,
      count(*) FILTER (WHERE ${phase} = 'closed' AND coalesce(b.ballot_count,0) = 0)::int AS no_votes,
      coalesce(sum(coalesce(v.eligible,0)),0)::int AS eligible_entries,
      coalesce(sum(coalesce(v.participated,0)),0)::int AS participated_entries
    FROM elections e ${voterJoin} ${optionJoin} ${ballotJoin}
    WHERE ${predicates(scopeUser, { organisationId: filters.organisationId }, false)}
  `);
  const summary = rowsOf<Record<string, unknown>>(summaryResult)[0] ?? {};
  const where = predicates(scopeUser, filters);
  const offset = (page - 1) * pageSize;
  const [pageResult, managerResult, filteredCountResult] = await Promise.all([
    db.execute(sql`
      SELECT e.id, e.title, e.type, e.status AS stored_status, e.timezone, e.opens_at, e.closes_at, e.created_at,
        ${phase} AS phase,
        coalesce(v.eligible,0)::int AS eligible, coalesce(v.participated,0)::int AS participated,
        CASE WHEN coalesce(v.eligible,0) = 0 THEN 0 ELSE round(coalesce(v.participated,0)::numeric * 100 / v.eligible, 1) END AS turnout,
        coalesce(o.option_count,0)::int AS option_count, coalesce(b.ballot_count,0)::int AS ballot_count,
        coalesce(m.managers,'') AS managers,
        CASE
          WHEN ${phase} IN ('scheduled','live','draft') THEN 'not applicable while voting is not closed'
          WHEN coalesce(v.eligible,0) = 0 THEN 'no eligible voters'
          WHEN e.type = 'candidate' AND coalesce(o.option_count,0) = 0 THEN 'no contestants'
          WHEN coalesce(b.ballot_count,0) = 0 THEN 'no votes cast'
          WHEN ${phase} = 'published' THEN 'published'
          ELSE 'results available'
        END AS result_state,
        CASE
          WHEN coalesce(v.eligible,0) = 0 THEN 'No eligible voters'
          WHEN e.type = 'candidate' AND coalesce(o.option_count,0) = 0 THEN 'No contestants'
          WHEN ${phase} = 'closed' AND coalesce(b.ballot_count,0) = 0 THEN 'No votes cast'
          WHEN e.status = 'open' AND now() >= e.closes_at THEN 'Closing state awaiting persistence'
          WHEN ${phase} = 'live' AND e.closes_at <= now() + (${CLOSING_SOON_MINUTES} * interval '1 minute') THEN 'Closing soon'
          ELSE NULL
        END AS attention
      FROM elections e ${voterJoin} ${optionJoin} ${ballotJoin} ${managerJoin}
      WHERE ${where}
      ORDER BY e.created_at DESC, e.id
      LIMIT ${pageSize + 1} OFFSET ${offset}
    `),
    db.execute(sql`
      SELECT DISTINCT a.id, a.name
      FROM admins a JOIN election_admins ea ON ea.admin_id = a.id JOIN elections e ON e.id = ea.election_id
      WHERE a.is_active = true AND a.account_status = 'active' AND ${predicates(scopeUser, { organisationId: filters.organisationId }, false)}
      ORDER BY a.name
    `),
    db.execute(sql`
      SELECT count(*)::int AS filtered_total
      FROM elections e ${voterJoin} ${optionJoin} ${ballotJoin}
      WHERE ${where}
    `),
  ]);
  const rows = rowsOf<Record<string, unknown>>(pageResult);
  const total = Number(rowsOf<Record<string, unknown>>(filteredCountResult)[0]?.filtered_total ?? 0);
  const pageRows = rows.slice(0, pageSize).map((row): MonitoringElection => ({
    id: String(row.id), title: String(row.title), type: row.type as 'candidate' | 'poll',
    status: row.phase as MonitoringStatus, storedStatus: String(row.stored_status), timezone: String(row.timezone),
    opensAt: new Date(String(row.opens_at)).toISOString(), closesAt: new Date(String(row.closes_at)).toISOString(),
    createdAt: new Date(String(row.created_at)).toISOString(), eligible: Number(row.eligible),
    participated: Number(row.participated), turnout: Number(row.turnout), optionCount: Number(row.option_count),
    ballotCount: Number(row.ballot_count), managers: String(row.managers), resultState: String(row.result_state),
    attention: row.attention == null ? null : String(row.attention),
  }));
  return {
    serverNow: new Date(String(summary.server_now)).toISOString(), refreshedAt: new Date(String(summary.server_now)).toISOString(),
    page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)), elections: pageRows,
    summary: {
      total, scheduled: Number(summary.scheduled ?? 0), live: Number(summary.live ?? 0), draft: Number(summary.draft ?? 0),
      closed: Number(summary.closed ?? 0), published: Number(summary.published ?? 0), attention: Number(summary.attention ?? 0),
      noVotes: Number(summary.no_votes ?? 0), eligibleEntries: Number(summary.eligible_entries ?? 0),
      participatedEntries: Number(summary.participated_entries ?? 0),
    },
    managers: rowsOf<Record<string, unknown>>(managerResult).map((row) => ({ id: String(row.id), name: String(row.name) })),
  };
}
