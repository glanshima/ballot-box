import { describe, expect, it } from 'vitest';
import { renderElectionEmailBranding, renderElectionEmailShell, renderEmailButton } from '../lib/email-branding';
import { formatEmailFrom, parseEmailSender } from '../lib/messaging/email-sender';
import { renderTemplate } from '../lib/messaging/templates';

describe('election email branding', () => {
  it('fully suppresses branding when mode is none, even if old branding fields remain', () => {
    expect(renderElectionEmailBranding({
      brandingMode: 'none',
      brandingOrgName: 'Example Association',
      brandingLeftLogoUrl: 'https://example.com/logo.png',
      brandingBannerUrl: 'https://example.com/banner.png',
    })).toBe('');
  });

  it('respects a right-only logo selection without falling back to the left logo', () => {
    const html = renderElectionEmailBranding({
      brandingMode: 'logos',
      brandingLogoLayout: 'right',
      brandingLeftLogoUrl: 'https://example.com/left.png',
      brandingRightLogoUrl: 'https://example.com/right.png',
    });
    expect(html).toContain('right.png');
    expect(html).not.toContain('left.png');
  });

  it('renders the letterhead logo, organisation name and details in a centered order', () => {
    const html = renderElectionEmailBranding({
      brandingMode: 'letterhead',
      brandingLeftLogoUrl: 'https://example.com/logo.png',
      brandingOrgName: 'Example Association',
      brandingOrgAddress: '12 Main Street',
      brandingOrgPhone: '+234 800 000 0000',
      brandingOrgEmail: 'info@example.com',
      brandingOrgWebsite: 'https://example.com',
    });
    expect(html.indexOf('logo.png')).toBeLessThan(html.indexOf('Example Association'));
    expect(html.indexOf('Example Association')).toBeLessThan(html.indexOf('12 Main Street'));
    expect(html).toContain('text-align:center');
    expect(html).toContain('info@example.com');
    expect(html).toContain('https://example.com');
  });


  it('places the organisation name and contact details between two logos in a letterhead', () => {
    const html = renderElectionEmailBranding({
      brandingMode: 'letterhead',
      brandingLeftLogoUrl: 'https://example.com/primary.png',
      brandingRightLogoUrl: 'https://example.com/secondary.png',
      brandingOrgName: 'Example Association',
      brandingOrgAddress: '12 Main Street',
    });
    const primary = html.indexOf('primary.png');
    const name = html.indexOf('Example Association');
    const secondary = html.indexOf('secondary.png');
    expect(primary).toBeGreaterThanOrEqual(0);
    expect(primary).toBeLessThan(name);
    expect(name).toBeLessThan(secondary);
    expect(html).toContain('width:20%');
    expect(html).toContain('width:60%');
    expect(html).toContain('width:20%');
  });

  it('uses a centered single-logo letterhead when only one logo is available', () => {
    const html = renderElectionEmailBranding({
      brandingMode: 'letterhead',
      brandingLeftLogoUrl: 'https://example.com/primary.png',
      brandingOrgName: 'Example Association',
    });
    expect(html).toContain('primary.png');
    expect(html).toContain('Example Association');
    expect(html).not.toContain('secondary.png');
  });

  it('does not render unsafe image or button URLs', () => {
    expect(renderElectionEmailBranding({
      brandingMode: 'banner',
      brandingBannerUrl: 'javascript:alert(1)',
    })).toBe('');
    expect(renderEmailButton('Continue', 'javascript:alert(1)')).toBe('');
  });

  it('uses centered BallotBox platform branding by default', () => {
    const html = renderElectionEmailShell('<p>Platform message</p>');
    expect(html).toContain('aria-label="BallotBox logo"');
    expect(html).toContain('Ballot<span style="color:#1B4DD8;">Box</span>');
    expect(html).toContain('border-top:2px solid #4338ca');
    expect(html.indexOf('BallotBox logo')).toBeLessThan(html.indexOf('Platform message'));
  });

  it('does not replace an explicitly selected organisation branding mode with platform branding', () => {
    const html = renderElectionEmailShell('<p>Organisation message</p>', {
      brandingMode: 'letterhead',
      brandingLeftLogoUrl: 'https://example.com/org.png',
      brandingOrgName: 'Example Association',
    });
    expect(html).toContain('org.png');
    expect(html).toContain('Example Association');
    expect(html).not.toContain('BallotBox logo');
  });

  it('wraps the email in a consistent responsive table layout', () => {
    const html = renderElectionEmailShell('<p>Message body</p>');
    expect(html).toContain('max-width:600px');
    expect(html).toContain('role="presentation"');
    expect(html).toContain('Message body');
    expect(html).toContain('automated message from Ballot Box');
  });
});

describe('email sender identity', () => {
  it('uses the configured display name and verified mailbox consistently', () => {
    expect(parseEmailSender({
      EMAIL_FROM: 'no-reply@example.com',
      EMAIL_FROM_NAME: 'Example Association',
    })).toEqual({ name: 'Example Association', email: 'no-reply@example.com' });
    expect(formatEmailFrom({
      EMAIL_FROM: 'Ballot Box <no-reply@example.com>',
    })).toBe('Ballot Box <no-reply@example.com>');
  });

  it('allows an election display name to override the platform default safely', () => {
    expect(formatEmailFrom({ EMAIL_FROM: 'no-reply@example.com' }, 'Example Association via Ballot Box')).toBe('Example Association via Ballot Box <no-reply@example.com>');
  });

  it('lets EMAIL_FROM_NAME override a name embedded in EMAIL_FROM', () => {
    expect(formatEmailFrom({
      EMAIL_FROM: 'Old Name <no-reply@example.com>',
      EMAIL_FROM_NAME: 'New Name',
    })).toBe('New Name <no-reply@example.com>');
  });

  it('rejects malformed mailbox and unsafe display names', () => {
    expect(() => parseEmailSender({ EMAIL_FROM: 'not-an-email' })).toThrow();
    expect(() => parseEmailSender({
      EMAIL_FROM: 'no-reply@example.com',
      EMAIL_FROM_NAME: 'Name\r\nBcc: attacker@example.com',
    })).toThrow();
  });
});

describe('email message templates', () => {
  it('uses a prominent voting CTA while retaining the link in plain text', () => {
    const result = renderTemplate('invitation', 'email', {
      electionTitle: 'Annual Election',
      link: 'https://ballotbox.example/vote/token',
      branding: { brandingMode: 'none' },
    });
    expect(result.html).toContain('Open your voting link');
    expect(result.html).toContain('https://ballotbox.example/vote/token');
    expect(result.text).toContain('https://ballotbox.example/vote/token');
    expect(result.html).not.toContain('branding');
  });

  it('uses a results CTA only when results are public', () => {
    const publicResult = renderTemplate('results_published', 'email', {
      electionTitle: 'Annual Election',
      resultsPublic: true,
      resultsUrl: 'https://ballotbox.example/results/123',
    });
    const privateResult = renderTemplate('results_published', 'email', {
      electionTitle: 'Annual Election',
      resultsPublic: false,
      resultsUrl: 'https://ballotbox.example/results/123',
    });
    expect(publicResult.html).toContain('View election results');
    expect(privateResult.html).not.toContain('View election results');
    expect(privateResult.text).toContain('not publicly visible');
  });
});
