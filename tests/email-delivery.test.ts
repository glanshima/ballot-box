import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }));

vi.mock('../lib/messaging', () => ({ sendMessage: sendMock }));

import {
  sendAdminSetupEmail,
  sendConsentEmail,
  sendInvitationEmail,
  sendNominationOtpEmail,
  sendPasswordResetEmail,
} from '../lib/email';

beforeEach(() => {
  sendMock.mockReset();
  sendMock.mockResolvedValue({ ok: true, providerId: 'email_test_123' });
});

describe('election email delivery through the configured provider', () => {
  it('sends administrator setup email through the provider abstraction', async () => {
    await sendAdminSetupEmail({
      to: 'admin@example.com',
      name: 'Ada Admin',
      roleLabel: 'Election Manager',
      link: 'https://example.com/setup/one-time-token',
    });

    expect(sendMock).toHaveBeenCalledWith('email', expect.objectContaining({
      to: 'admin@example.com',
      subject: 'Set up your Ballot Box administrator account',
      templateKey: 'admin_invitation',
    }));
  });

  it('preserves organisation branding for a System Admin invitation', async () => {
    await sendAdminSetupEmail({
      to: 'system-admin@example.com',
      name: 'Ada Admin',
      roleLabel: 'System Admin',
      link: 'https://example.com/setup/one-time-token',
      branding: {
        brandingMode: 'letterhead',
        brandingOrgName: 'Example Cooperative',
        brandingLeftLogoUrl: 'https://example.com/cooperative.png',
      },
    });

    expect(sendMock).toHaveBeenCalledWith('email', expect.objectContaining({
      to: 'system-admin@example.com',
      fromName: 'Example Cooperative via Ballot Box',
      html: expect.stringContaining('cooperative.png'),
    }));
  });

  it('sends voter invitations with the one-time voting link', async () => {
    await sendInvitationEmail({
      to: 'voter@example.com',
      name: 'Ada Voter',
      electionTitle: 'Annual Election',
      link: 'https://example.com/vote/one-time-token',
      closesAt: new Date('2026-12-31T12:00:00Z'),
      branding: { brandingMode: 'letterhead', brandingOrgName: 'Example Cooperative' },
    });

    expect(sendMock).toHaveBeenCalledWith('email', expect.objectContaining({
      to: 'voter@example.com',
      fromName: 'Example Cooperative via Ballot Box',
      subject: 'Your voting link: Annual Election',
      templateKey: 'voter_invitation',
      text: expect.stringContaining('https://example.com/vote/one-time-token'),
      html: expect.stringContaining('https://example.com/vote/one-time-token'),
    }));
  });

  it('sends password reset emails through the configured provider', async () => {
    await sendPasswordResetEmail({
      to: 'admin@example.com',
      name: 'Ada Admin',
      link: 'https://example.com/reset/one-time-token',
    });

    expect(sendMock).toHaveBeenCalledWith('email', expect.objectContaining({
      to: 'admin@example.com',
      subject: 'Reset your Ballot Box password',
      templateKey: 'password_reset',
    }));
  });

  it('sends nominee consent emails with their consent deadline', async () => {
    await sendConsentEmail({
      to: 'nominee@example.com',
      name: 'Ada Nominee',
      electionTitle: 'Annual Election',
      position: 'Chairperson',
      link: 'https://example.com/consent/one-time-token',
      expiresAt: new Date('2026-12-29T12:00:00Z'),
      hours: 48,
    });

    expect(sendMock).toHaveBeenCalledWith('email', expect.objectContaining({
      to: 'nominee@example.com',
      subject: 'Consent needed: Annual Election',
      templateKey: 'nomination_consent',
      text: expect.stringContaining('expires in 48 hours'),
    }));
  });

  it('sends nomination OTP emails with the one-time code', async () => {
    await sendNominationOtpEmail({
      to: 'voter@example.com',
      name: 'Ada Voter',
      electionTitle: 'Annual Election',
      code: '482916',
      minutes: 10,
    });

    expect(sendMock).toHaveBeenCalledWith('email', expect.objectContaining({
      to: 'voter@example.com',
      subject: 'Your nomination code: Annual Election',
      templateKey: 'nomination_otp',
      text: expect.stringContaining('482916'),
    }));
  });

  it('keeps an actionable error when email is not configured', async () => {
    sendMock.mockResolvedValueOnce({ ok: false, retryable: false, reason: 'channel_not_configured' });

    await expect(sendInvitationEmail({
      to: 'voter@example.com',
      name: null,
      electionTitle: 'Annual Election',
      link: 'https://example.com/vote/token',
      closesAt: new Date('2026-12-31T12:00:00Z'),
    })).rejects.toThrow('Email is not configured. Use "Export links as CSV" instead.');
  });

  it('does not expose raw provider failures to callers', async () => {
    sendMock.mockResolvedValueOnce({ ok: false, retryable: false, reason: 'http_401' });

    await expect(sendPasswordResetEmail({
      to: 'admin@example.com',
      name: 'Ada Admin',
      link: 'https://example.com/reset/token',
    })).rejects.toThrow('Email provider rejected the message');
  });
});
