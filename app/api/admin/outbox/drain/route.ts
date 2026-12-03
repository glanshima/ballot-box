import { NextResponse } from 'next/server';
import { electionFor, getAdminUser } from '@/lib/authz';
import { drainOutbox } from '@/lib/messaging/outbox';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Secured drain endpoint for the Sending panel (admin session; called every ~60 s while the panel is open).
 * External schedulers use /api/cron/daily with `Authorization: Bearer $CRON_SECRET` (it also drains).
 */
export async function POST(request: Request) {
  const user = await getAdminUser();
  if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { electionId?: string };
  if (body.electionId && !(await electionFor(user, body.electionId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const summary = await drainOutbox({ electionId: body.electionId, batch: 20 });
  return NextResponse.json(summary, { headers: { 'Cache-Control': 'no-store' } });
}
