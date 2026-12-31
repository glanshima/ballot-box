import { NextResponse } from 'next/server';
import { electionFor, getAdminUser } from '@/lib/authz';
import { drainOutbox, pendingLifecycleEmailNotices } from '@/lib/messaging/outbox';
import { unexpectedApiError } from '@/lib/errors/api';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Secured drain endpoint for the Sending panel (admin session; called every ~60 s while the panel is open).
 * External schedulers use /api/cron/daily with `Authorization: Bearer $CRON_SECRET` (it also drains).
 */
export async function POST(request: Request) {
  try {
    const user = await getAdminUser();
    if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    const body = (await request.json().catch(() => ({}))) as { electionId?: string; lifecycleOnly?: boolean };
    if (body.electionId && !(await electionFor(user, body.electionId))) {
      return NextResponse.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    const summary = await drainOutbox({ electionId: body.electionId, batch: 20, lifecycleOnly: body.lifecycleOnly === true });
    const pending = body.lifecycleOnly && body.electionId ? await pendingLifecycleEmailNotices(body.electionId) : undefined;
    return NextResponse.json({ ...summary, pending }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json(unexpectedApiError('outbox.drain', error), { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
