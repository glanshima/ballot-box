import { sql } from 'drizzle-orm';
import { getDb, rowsOf } from '@/lib/db/client';
import { sendMessage } from '@/lib/messaging';

export async function queueBillingNotice(orderId: string, event: string, subject: string, message: string) {
  await getDb().execute(sql`
    INSERT INTO billing_notices (event_key, recipient, subject, message)
    SELECT ${event} || ':' || o.id::text, COALESCE(p.verification_metadata->>'billingEmail', a.email), ${subject}, ${message}
    FROM election_orders o JOIN admins a ON a.id = o.created_by_admin_id
    LEFT JOIN payment_transactions p ON p.order_id = o.id
    WHERE o.id = ${orderId}::uuid LIMIT 1
    ON CONFLICT (event_key) DO NOTHING
  `);
}

/** Claim due notices for a short lease before delivery. Failed deliveries retry later. */
export async function drainBillingNotices() {
  const rows = rowsOf<{ id: string; recipient: string; subject: string; message: string }>(await getDb().execute(sql`
    WITH due AS (
      SELECT id FROM billing_notices WHERE sent_at IS NULL AND next_attempt_at <= now()
      ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 40
    )
    UPDATE billing_notices n SET next_attempt_at = now() + interval '15 minutes', attempts = attempts + 1
    FROM due WHERE n.id = due.id RETURNING n.id, n.recipient, n.subject, n.message
  `));
  let sent = 0;
  for (const row of rows) {
    const result = await sendMessage('email', { to: row.recipient, subject: row.subject, text: row.message, templateKey: 'billing_notice' });
    if (result.ok) {
      await getDb().execute(sql`UPDATE billing_notices SET sent_at = now() WHERE id = ${row.id}::uuid`);
      sent++;
    }
  }
  return { claimed: rows.length, sent };
}
