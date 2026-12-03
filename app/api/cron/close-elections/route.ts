// Kept so existing deployments' cron entries keep working; the real job is /api/cron/daily.
export { GET, dynamic, maxDuration } from '../daily/route';
