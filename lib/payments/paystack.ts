import { createHmac, timingSafeEqual } from 'node:crypto';

export type PaystackCheckoutInput = {
  email: string;
  amountMinor: number;
  currency: string;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, unknown>;
};

export type PaystackVerifiedTransaction = {
  reference: string;
  status: string;
  amount: number;
  currency: string;
  paid_at: string | null;
  gateway_response: string | null;
};

function secretKey() {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error('Paystack is not configured.');
  return key;
}

function validMinorAmount(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

export async function initializePaystackCheckout(input: PaystackCheckoutInput) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) throw new Error('Enter a valid billing email.');
  if (!validMinorAmount(input.amountMinor)) throw new Error('Payment amount must be a positive whole number in minor units.');
  if (!/^[A-Z]{3}$/.test(input.currency)) throw new Error('Use a valid three-letter currency code.');
  if (!/^[A-Za-z0-9._=-]{8,100}$/.test(input.reference)) throw new Error('Payment reference is invalid.');
  const callback = new URL(input.callbackUrl);
  if (callback.protocol !== 'https:' && callback.hostname !== 'localhost') throw new Error('Paystack callback URL must use HTTPS.');

  const response = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: input.email,
      amount: input.amountMinor,
      currency: input.currency,
      reference: input.reference,
      callback_url: callback.toString(),
      metadata: input.metadata ?? {},
    }),
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => null) as {
    status?: boolean;
    message?: string;
    data?: { authorization_url?: string; access_code?: string; reference?: string };
  } | null;
  if (!response.ok || !payload?.status || !payload.data?.authorization_url || payload.data.reference !== input.reference) {
    throw new Error(payload?.message || 'Paystack could not initialize this payment.');
  }
  const authorizationUrl = new URL(payload.data.authorization_url);
  if (authorizationUrl.protocol !== 'https:' || !['paystack.com', 'checkout.paystack.com'].some((host) => authorizationUrl.hostname === host || authorizationUrl.hostname.endsWith(`.${host}`))) {
    throw new Error('Paystack returned an invalid checkout URL.');
  }
  return { authorizationUrl: authorizationUrl.toString(), accessCode: payload.data.access_code ?? null, reference: payload.data.reference };
}

export async function verifyPaystackTransaction(reference: string): Promise<PaystackVerifiedTransaction> {
  if (!/^[A-Za-z0-9._=-]{8,100}$/.test(reference)) throw new Error('Payment reference is invalid.');
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secretKey()}` },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => null) as {
    status?: boolean;
    message?: string;
    data?: PaystackVerifiedTransaction;
  } | null;
  if (!response.ok || !payload?.status || !payload.data) throw new Error(payload?.message || 'Paystack transaction verification failed.');
  return payload.data;
}

function safeEqualHex(expected: Buffer, suppliedHex: string): boolean {
  if (!/^[a-f0-9]{128}$/i.test(suppliedHex)) return false;
  const supplied = Buffer.from(suppliedHex, 'hex');
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}

/**
 * Supports Paystack's current timestamped Paystack-Signature (whsec_ key)
 * and legacy X-Paystack-Signature (secret API key). Pass the raw body unchanged.
 */
export function verifyPaystackWebhookSignature(
  rawBody: string,
  signature: string | null,
  options: { secretKey?: string; signingSecret?: string; nowSeconds?: number } = {},
): boolean {
  if (!signature) return false;
  const fields = signature.split(',').map((part) => part.trim());
  const timestamp = fields.find((part) => part.startsWith('t='))?.slice(2);
  const signatures = fields.filter((part) => part.startsWith('v1=')).map((part) => part.slice(3).split(':').at(-1) ?? '');
  if (timestamp && signatures.length && options.signingSecret) {
    if (!/^\d{1,12}$/.test(timestamp)) return false;
    const time = Number(timestamp);
    const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(time) || Math.abs(now - time) > 300) return false;
    const expected = createHmac('sha512', options.signingSecret).update(`${timestamp}.${rawBody}`, 'utf8').digest();
    if (signatures.some((value) => safeEqualHex(expected, value))) return true;
  }
  if (options.secretKey && !timestamp) {
    const expected = createHmac('sha512', options.secretKey).update(rawBody, 'utf8').digest();
    return safeEqualHex(expected, signature);
  }
  return false;
}
