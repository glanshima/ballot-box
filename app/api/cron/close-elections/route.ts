// Keep the legacy cron path working while delegating to the daily job.
import { GET as dailyGet } from '../daily/route';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  return dailyGet(request);
}
