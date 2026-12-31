import { describe, expect, it } from 'vitest';
import {
  availableChannels, onFailure, otpChannelsFor, pickChannel, planDelivery, remainingBudget, retryDelayMs, unreachableReason, validateDeliveryChannels,
} from '@/lib/messaging/channels';
import { renderTemplate } from '@/lib/messaging/templates';
import { sendMessage } from '@/lib/messaging';

const order = ['email', 'whatsapp', 'sms'] as const;

describe('channel selection', () => {
  it('picks exactly one channel: first in priority with an address', () => {
    expect(pickChannel({ email: 'a@x.com', phone: '+2348031234567' }, order)).toBe('email');
    expect(pickChannel({ email: null, phone: '+2348031234567' }, order)).toBe('whatsapp');
    expect(pickChannel({ email: null, phone: null }, order)).toBeNull();
  });
  it('skips channels already tried (fallback)', () => {
    expect(pickChannel({ email: 'a@x.com', phone: '+234803' }, order, ['email'])).toBe('whatsapp');
    expect(pickChannel({ email: 'a@x.com', phone: '+234803' }, order, ['email', 'whatsapp'])).toBe('sms');
    expect(pickChannel({ email: 'a@x.com', phone: '+234803' }, order, ['email', 'whatsapp', 'sms'])).toBeNull();
  });
  it('single-channel elections never fall to another channel', () => {
    expect(pickChannel({ email: 'a@x.com', phone: '+234803' }, ['sms'])).toBe('sms');
    expect(pickChannel({ email: 'a@x.com', phone: null }, ['sms'])).toBeNull();
    expect(unreachableReason({ email: 'a@x.com', phone: null }, ['sms'])).toMatch(/phone/);
    expect(unreachableReason({ email: null, phone: '+234' }, ['email'])).toMatch(/email/);
  });
  it('plans delivery with per-channel counts, unreachable and worst case', () => {
    const p = planDelivery([{ email: 'a@x', phone: '+1' }, { email: null, phone: '+2' }, { email: null, phone: null }], order);
    expect(p).toEqual({ perChannel: { email: 1, sms: 0, whatsapp: 1 }, unreachable: 1, worstCaseMessages: 3 + 2 });
  });
  it('OTP channels follow identifier kind', () => {
    expect(otpChannelsFor('email', order)).toEqual(['email']);
    expect(otpChannelsFor('phone', order)).toEqual(['whatsapp', 'sms']);
  });
});

describe('server-side channel validation', () => {
  const avail = ['email', 'sms'] as const;
  it('rejects empty, unknown, duplicate and unconfigured', () => {
    expect(validateDeliveryChannels([], avail).ok).toBe(false);
    expect(validateDeliveryChannels(['fax'], avail).ok).toBe(false);
    expect(validateDeliveryChannels(['email', 'email'], avail).ok).toBe(false);
    expect(validateDeliveryChannels(['whatsapp'], avail).ok).toBe(false);
    expect(validateDeliveryChannels(['email', 'sms'], avail)).toEqual({ ok: true, channels: ['email', 'sms'] });
  });
  it('availability is driven purely by env', () => {
    expect(availableChannels({})).toEqual([]);
    expect(availableChannels({ EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'k', EMAIL_FROM: 'a@b.c' })).toEqual(['email']);
    expect(availableChannels({ RESEND_API_KEY: 'k', EMAIL_FROM: 'a@b.c' })).toEqual(['email']); // legacy deployments
    expect(availableChannels({ EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'k', EMAIL_FROM: 'a@b.c', SMS_PROVIDER: 'termii', SMS_API_KEY: 'k' })).toEqual(['email', 'sms']);
  });
});

describe('failure handling and budgets', () => {
  it('never falls back on quota; retries transient; falls back on permanent', () => {
    expect(onFailure({ retryable: true, quotaExceeded: true }, 1, true)).toBe('wait_quota');
    expect(onFailure({ retryable: true }, 1, true)).toBe('retry');
    expect(onFailure({ retryable: true }, 4, true)).toBe('fallback');
    expect(onFailure({ retryable: false }, 1, true)).toBe('fallback');
    expect(onFailure({ retryable: false, safeToFallback: false }, 1, true)).toBe('unknown');
    expect(onFailure({ retryable: true, safeToFallback: false }, 1, true)).toBe('unknown');
    expect(onFailure({ retryable: true, safeToFallback: false }, 4, true)).toBe('unknown');
    expect(onFailure({ retryable: false }, 1, false)).toBe('failed');
  });
  it('backoff 5m, 30m, 2h', () => {
    expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([300_000, 1_800_000, 7_200_000, 7_200_000]);
  });
  it('bulk keeps the OTP reserve; OTPs use everything', () => {
    expect(remainingBudget(100, 40, 0, 'bulk')).toBe(60);
    expect(remainingBudget(100, 40, 60, 'bulk')).toBe(0);
    expect(remainingBudget(100, 40, 60, 'otp')).toBe(40);
    expect(remainingBudget(100, 40, 120, 'otp')).toBe(0);
  });
});

describe('templates and provider contract', () => {
  it('escapes html and never invents free text', () => {
    const r = renderTemplate('invitation', 'email', { name: '<b>x</b>', electionTitle: 'A&B', link: 'https://x/y' });
    expect(r.html).not.toContain('<b>x</b>');
    expect(r.html).toContain('A&amp;B');
    expect(renderTemplate('otp', 'sms', { electionTitle: 'T', code: '123456' }).text).toContain('123456');
  });
  it('sendMessage returns channel_not_configured instead of throwing', async () => {
    expect(await sendMessage('sms', { to: '+1', text: 'x' }, {})).toEqual({ ok: false, retryable: false, reason: 'channel_not_configured' });
  });
});
