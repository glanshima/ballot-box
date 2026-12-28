/**
 * Sends a probe email through the same configured provider used by Ballot Box.
 * Run:  npm run email:test -- recipient@example.com
 */
import { config } from 'dotenv';

config({ path: ['.env.local', '.env'] });

import { sendMessage } from '../lib/messaging';

async function main() {
  const to = process.argv[2];
  if (!to) throw new Error('Usage: npm run email:test -- recipient@example.com');
  const from = process.env.EMAIL_FROM;
  if (!from) throw new Error('EMAIL_FROM must be set.');

  const result = await sendMessage('email', {
    to,
    subject: 'Ballot Box email test',
    text: `Ballot Box email delivery is configured.\nSender: ${from}\nSent: ${new Date().toISOString()}\n`,
    templateKey: 'email_test',
  });
  if (!result.ok) throw new Error(`Email test failed: ${result.reason}`);
  console.log(`Sent ${result.providerId ?? '(no provider id returned)'} from ${from} to ${to}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
