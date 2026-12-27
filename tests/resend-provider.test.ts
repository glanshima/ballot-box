import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resendProvider } from '../lib/messaging/providers/resend';

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));

describe('Resend HTTP provider', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends a branded email through the Resend API and returns its provider id', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 're_test_123' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));

    const result = await resendProvider({
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'Ballot Box <no-reply@example.com>',
    }).send({
      to: 'voter@example.com',
      fromName: 'Example Cooperative via Ballot Box',
      subject: 'Your voting link',
      text: 'Your personal voting link is ready.',
      html: '<p>Your personal voting link is ready.</p>',
    });

    expect(result).toEqual({ ok: true, providerId: 're_test_123' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer re_test_key');
    expect(JSON.parse(String(init.body))).toMatchObject({
      from: 'Example Cooperative via Ballot Box <no-reply@example.com>',
      to: ['voter@example.com'],
      subject: 'Your voting link',
      text: 'Your personal voting link is ready.',
      html: '<p>Your personal voting link is ready.</p>',
    });
  });

  it('marks Resend quota responses as retryable without falling back', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'rate limited' }), { status: 429 }));

    const result = await resendProvider({
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM: 'no-reply@example.com',
    }).send({ to: 'voter@example.com', subject: 'Test', text: 'Test' });

    expect(result).toEqual({
      ok: false,
      retryable: true,
      quotaExceeded: true,
      reason: 'http_429',
    });
  });
});
