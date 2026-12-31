import { loadEnvConfig } from '@next/env';
import { parseEmailSender } from '../lib/messaging/email-sender';

// Load .env.local so `vercel env pull` can be followed by this check locally.
loadEnvConfig(process.cwd());

async function main() {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!apiKey) {
    console.error('BREVO_API_KEY is not set in this environment.');
    process.exitCode = 1;
    return;
  }

  let senderEmail: string;
  try {
    senderEmail = parseEmailSender(process.env).email.toLowerCase();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'EMAIL_FROM is invalid.');
    process.exitCode = 1;
    return;
  }

  const headers = { 'api-key': apiKey, accept: 'application/json' };
  const options = { method: 'GET', headers, signal: AbortSignal.timeout(10_000) };
  const [accountResponse, sendersResponse] = await Promise.all([
    fetch('https://api.brevo.com/v3/account', options),
    fetch('https://api.brevo.com/v3/senders', options),
  ]);

  if (!accountResponse.ok) {
    console.error(`Brevo API key check failed (HTTP ${accountResponse.status}).`);
    process.exitCode = 1;
    return;
  }
  if (!sendersResponse.ok) {
    console.error(`Brevo sender lookup failed (HTTP ${sendersResponse.status}).`);
    process.exitCode = 1;
    return;
  }

  const account = await accountResponse.json() as { email?: string; companyName?: string; relay?: { enabled?: boolean } };
  const senderData = await sendersResponse.json() as { senders?: Array<{ email?: string; active?: boolean }> };
  const sender = senderData.senders?.find((item) => item.email?.toLowerCase() === senderEmail);
  const relayEnabled = account.relay?.enabled === true;
  const senderActive = sender?.active === true;

  console.log('Brevo API key: valid');
  console.log(`Brevo account: ${account.companyName || account.email || 'authenticated'}`);
  console.log(`Transactional relay: ${relayEnabled ? 'enabled' : 'not enabled'}`);
  console.log(`EMAIL_FROM sender (${senderEmail}): ${senderActive ? 'active' : sender ? 'not active' : 'not registered'}`);

  if (!relayEnabled || !senderActive) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error('Brevo configuration check could not complete:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
