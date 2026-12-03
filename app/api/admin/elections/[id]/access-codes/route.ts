import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit';
import { electionFor, getAdminUser } from '@/lib/authz';
import { toCsv } from '@/lib/csv';
import { generateAccessCode, hashAccessCode } from '@/lib/crypto';
import { getDb } from '@/lib/db/client';
import { voters } from '@/lib/db/schema';
import { canDistributeCodes } from '@/lib/grants';
import { checkLimitClosed } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * STANDARD MODE access codes (export-once rule).
 * Raw codes exist ONLY in this response: they are hashed (scrypt) before storage and can never be
 * exported again. Lost codes => regenerate. Returns 403 while blind mode is on.
 * Form fields: mode = "missing" | "all"; for "all" the field `confirm` must equal REGENERATE.
 * Personal voting tokens are never part of this export.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getAdminUser();
  if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const election = await electionFor(user, id);
  if (!election) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await canDistributeCodes(user, election))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (election.blindCodeDelivery) return NextResponse.json({ error: 'Forbidden: blind code distribution is on.' }, { status: 403 });
  if (!(await checkLimitClosed('emailSend', `codes:${user.email}`))) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });

  const form = await request.formData().catch(() => null);
  const mode = form?.get('mode') === 'all' ? 'all' : 'missing';
  if (mode === 'all' && form?.get('confirm') !== 'REGENERATE') {
    return NextResponse.json({ error: 'Type REGENERATE to confirm. Every distributed code will stop working.' }, { status: 400 });
  }

  const db = getDb();
  const targets = await db
    .select({ id: voters.id, name: voters.name, email: voters.email, phone: voters.phone })
    .from(voters)
    .where(and(eq(voters.electionId, id), eq(voters.hasVoted, false), mode === 'missing' ? isNull(voters.accessCodeHash) : undefined))
    .orderBy(asc(voters.createdAt));
  if (targets.length === 0) return NextResponse.json({ error: 'No voters need a code.' }, { status: 409 });

  // Hash first (a few at a time: scrypt is CPU-bound), then write each chunk in one statement.
  const rows: { v: (typeof targets)[number]; code: string; hash: string }[] = [];
  for (let i = 0; i < targets.length; i += 8) {
    rows.push(
      ...(await Promise.all(
        targets.slice(i, i + 8).map(async (v) => {
          const code = generateAccessCode();
          return { v, code, hash: await hashAccessCode(code) };
        }),
      )),
    );
  }
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const values = sql.join(chunk.map((r) => sql`(${r.v.id}::uuid, ${r.hash})`), sql`, `);
    await db.execute(sql`
      UPDATE voters v SET access_code_hash = x.h, access_code_set_at = now(),
        code_failed_attempts = 0, code_locked_until = NULL, code_lockouts = 0
      FROM (VALUES ${values}) AS x(id, h) WHERE v.id = x.id`);
  }
  // Counts only; never code values.
  await logAudit({ actor: user.email, action: mode === 'all' ? 'codes.regenerate_export' : 'codes.generate_export', electionId: id, meta: { count: rows.length } });

  const csv = toCsv([['name', 'email', 'phone', 'access_code'], ...rows.map((r) => [r.v.name ?? '', r.v.email ?? '', r.v.phone ?? '', r.code])]);
  return new NextResponse(csv, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="access-codes-${id}.csv"`, 'Cache-Control': 'no-store' },
  });
}
