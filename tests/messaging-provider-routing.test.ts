import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendMessage } from '@/lib/messaging';

const env = {
  NODE_ENV: 'test',
  EMAIL_PROVIDER: 'resend',
  RESEND_API_KEY: 're_test',
  BREVO_API_KEY: 'brevo_test',
  EMAIL_FROM: 'Ballot Box <no-reply@example.test>',
};

afterEach(() => vi.unstubAllGlobals());

describe('dual email provider routing', () => {
  it('uses Resend for transactional email by default and sends its stable idempotency key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'resend-1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await sendMessage('email', { to: 'person@example.test', text: 'Hello', idempotencyKey: 'logical-message-1' }, env);
    expect(result).toMatchObject({ ok: true, provider: 'resend', providerId: 'resend-1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.resend.com/emails');
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ 'Idempotency-Key': 'logical-message-1' });
  });

  it('routes designated bulk email through Brevo with a deterministic UUID idempotency key', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValue(new Response(JSON.stringify({ messageId: 'brevo-1' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const msg = { to: 'person@example.test', text: 'Reminder', purpose: 'bulk' as const, idempotencyKey: 'election:voter:reminder:1' };
    const result = await sendMessage('email', msg, { ...env, EMAIL_BULK_PROVIDER: 'brevo' });
    const retry = await sendMessage('email', msg, { ...env, EMAIL_BULK_PROVIDER: 'brevo' });
    expect(result).toMatchObject({ ok: true, provider: 'brevo', providerId: 'brevo-1' });
    expect(retry).toMatchObject({ ok: true, provider: 'brevo', providerId: 'brevo-1' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.brevo.com/v3/smtp/email');
    const firstBody = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body));
    const retryBody = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body));
    expect(firstBody.headers.idempotencyKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(retryBody.headers.idempotencyKey).toBe(firstBody.headers.idempotencyKey);
    expect(firstBody.headers).not.toHaveProperty('IdempotencyKey');
  });

  it('fails closed on ambiguous Brevo network and 5xx outcomes', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(new Response('provider error', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    const config = { ...env, EMAIL_BULK_PROVIDER: 'brevo' };
    const first = await sendMessage('email', {
      to: 'person@example.test', text: 'Reminder', purpose: 'bulk', idempotencyKey: 'brevo:timeout',
    }, config);
    const second = await sendMessage('email', {
      to: 'person@example.test', text: 'Reminder', purpose: 'bulk', idempotencyKey: 'brevo:server-error',
    }, config);
    expect(first).toMatchObject({ ok: false, retryable: false, safeToFallback: false, reason: 'brevo_delivery_unknown' });
    expect(second).toMatchObject({ ok: false, retryable: false, safeToFallback: false, reason: 'brevo_http_503_ambiguous' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not fail over when Brevo confirms an idempotency key was already processed', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(
      JSON.stringify({ code: 'duplicate_parameter', message: 'Email for the idempotency key has already been processed' }),
      { status: 400 },
    ));
    vi.stubGlobal('fetch', fetchMock);
    const result = await sendMessage('email', {
      to: 'person@example.test', text: 'Reminder', purpose: 'bulk', idempotencyKey: 'election:voter:reminder:duplicate',
    }, { ...env, EMAIL_BULK_PROVIDER: 'brevo' });
    expect(result).toMatchObject({ ok: false, provider: 'brevo', retryable: false, safeToFallback: false, reason: 'idempotency_duplicate' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps bulk email queued on Brevo quota rejection instead of spilling into Resend', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('rate limited', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await sendMessage('email', {
      to: 'person@example.test', text: 'Reminder', purpose: 'bulk', idempotencyKey: 'bulk:quota:1',
    }, { ...env, EMAIL_BULK_PROVIDER: 'brevo' });
    expect(result).toMatchObject({ ok: false, provider: 'brevo', retryable: true, quotaExceeded: true, safeToFallback: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.brevo.com/v3/smtp/email');
  });

  it('fails over from Resend to Brevo only after an explicit HTTP rejection', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ messageId: 'brevo-fallback' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await sendMessage('email', { to: 'person@example.test', text: 'Setup link', idempotencyKey: 'setup:123' }, { ...env, EMAIL_FALLBACK_PROVIDER: 'brevo' });
    expect(result).toMatchObject({ ok: true, provider: 'brevo', providerId: 'brevo-fallback' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.resend.com/emails');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.brevo.com/v3/smtp/email');
  });

  it('does not fail over after a network timeout because delivery is ambiguous', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('timeout'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await sendMessage('email', { to: 'person@example.test', text: 'Setup link', idempotencyKey: 'setup:456' }, { ...env, EMAIL_FALLBACK_PROVIDER: 'brevo' });
    expect(result).toMatchObject({ ok: false, retryable: true, safeToFallback: false, reason: 'network' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([503, 409])('does not fail over after an ambiguous HTTP %s response', async (status) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('provider response', { status }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await sendMessage('email', { to: 'person@example.test', text: 'Setup link', idempotencyKey: `setup:${status}` }, { ...env, EMAIL_FALLBACK_PROVIDER: 'brevo' });
    expect(result).toMatchObject({ ok: false, safeToFallback: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
