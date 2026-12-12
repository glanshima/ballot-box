import { describe, expect, it } from 'vitest';
import { resolveOrganisationBranding } from '../lib/organisation-branding';
import { renderElectionEmailBranding } from '../lib/email-branding';

const organisation = {
  id: 'org-1',
  brandingMode: 'letterhead' as const,
  brandingLogoLayout: 'both' as const,
  brandingBannerUrl: 'https://example.com/banner.png',
  brandingBannerPath: 'org/banner.png',
  logoUrl: 'https://example.com/org-primary.png',
  logoPath: 'org/primary.png',
  secondaryLogoUrl: 'https://example.com/org-secondary.png',
  secondaryLogoPath: 'org/secondary.png',
  name: 'Example Organisation',
  address: '1 Main Street',
  contactPhone: '+2348000000000',
  contactEmail: 'info@example.com',
  brandingWebsite: 'https://example.com',
};

describe('department-aware organisation branding', () => {
  it('inherits both organisation logos when department settings inherit', () => {
    const result = resolveOrganisationBranding(organisation, {
      primaryLogoMode: 'inherit', primaryLogoUrl: null, primaryLogoPath: null,
      secondaryLogoMode: 'inherit', secondaryLogoUrl: null, secondaryLogoPath: null,
    }, 'dept-1');
    expect(result.brandingLeftLogoUrl).toBe(organisation.logoUrl);
    expect(result.brandingRightLogoUrl).toBe(organisation.secondaryLogoUrl);
    expect(result.brandingLogoLayout).toBe('both');
    expect(result.departmentId).toBe('dept-1');
  });

  it('replaces only the primary logo when the department customises primary', () => {
    const result = resolveOrganisationBranding(organisation, {
      primaryLogoMode: 'custom', primaryLogoUrl: 'https://example.com/dept-primary.png', primaryLogoPath: 'dept/primary.png',
      secondaryLogoMode: 'inherit', secondaryLogoUrl: null, secondaryLogoPath: null,
    }, 'dept-1');
    expect(result.brandingLeftLogoUrl).toBe('https://example.com/dept-primary.png');
    expect(result.brandingLeftLogoPath).toBe('dept/primary.png');
    expect(result.brandingRightLogoUrl).toBe(organisation.secondaryLogoUrl);
  });

  it('replaces only the secondary logo when the department customises secondary', () => {
    const result = resolveOrganisationBranding(organisation, {
      primaryLogoMode: 'inherit', primaryLogoUrl: null, primaryLogoPath: null,
      secondaryLogoMode: 'custom', secondaryLogoUrl: 'https://example.com/dept-secondary.png', secondaryLogoPath: 'dept/secondary.png',
    }, 'dept-1');
    expect(result.brandingLeftLogoUrl).toBe(organisation.logoUrl);
    expect(result.brandingRightLogoUrl).toBe('https://example.com/dept-secondary.png');
  });

  it('hides each logo independently and recalculates the effective layout', () => {
    const primaryHidden = resolveOrganisationBranding(organisation, {
      primaryLogoMode: 'hidden', primaryLogoUrl: null, primaryLogoPath: null,
      secondaryLogoMode: 'inherit', secondaryLogoUrl: null, secondaryLogoPath: null,
    }, 'dept-1');
    expect(primaryHidden.brandingLeftLogoUrl).toBeNull();
    expect(primaryHidden.brandingRightLogoUrl).toBe(organisation.secondaryLogoUrl);
    expect(primaryHidden.brandingLogoLayout).toBe('right');

    const secondaryHidden = resolveOrganisationBranding(organisation, {
      primaryLogoMode: 'inherit', primaryLogoUrl: null, primaryLogoPath: null,
      secondaryLogoMode: 'hidden', secondaryLogoUrl: null, secondaryLogoPath: null,
    }, 'dept-1');
    expect(secondaryHidden.brandingLeftLogoUrl).toBe(organisation.logoUrl);
    expect(secondaryHidden.brandingRightLogoUrl).toBeNull();
    expect(secondaryHidden.brandingLogoLayout).toBe('left');
  });

  it('preserves organisation identity and banner while applying department logo overrides', () => {
    const result = resolveOrganisationBranding(organisation, {
      primaryLogoMode: 'custom', primaryLogoUrl: 'https://example.com/dept.png', primaryLogoPath: 'dept/logo.png',
      secondaryLogoMode: 'hidden', secondaryLogoUrl: null, secondaryLogoPath: null,
    }, 'dept-1');
    expect(result.brandingOrgName).toBe(organisation.name);
    expect(result.brandingBannerUrl).toBe(organisation.brandingBannerUrl);
    expect(result.brandingBannerPath).toBe(organisation.brandingBannerPath);
    expect(result.brandingOrgEmail).toBe(organisation.contactEmail);
  });

  it('respects a right-only organisation layout without moving the primary logo', () => {
    const rightOnlyOrganisation = { ...organisation, brandingLogoLayout: 'right' as const };
    const inherited = resolveOrganisationBranding(rightOnlyOrganisation, null, null);
    expect(inherited.brandingLeftLogoUrl).toBeNull();
    expect(inherited.brandingRightLogoUrl).toBe(organisation.secondaryLogoUrl);
    expect(inherited.brandingLogoLayout).toBe('right');

    const departmentPrimaryOverride = resolveOrganisationBranding(rightOnlyOrganisation, {
      primaryLogoMode: 'custom', primaryLogoUrl: 'https://example.com/dept-primary.png', primaryLogoPath: 'dept/primary.png',
      secondaryLogoMode: 'inherit', secondaryLogoUrl: null, secondaryLogoPath: null,
    }, 'dept-1');
    expect(departmentPrimaryOverride.brandingLeftLogoUrl).toBeNull();
    expect(departmentPrimaryOverride.brandingRightLogoUrl).toBe(organisation.secondaryLogoUrl);
  });

  it('uses a department secondary logo in the right slot when the organisation layout is right-only', () => {
    const rightOnlyOrganisation = { ...organisation, brandingLogoLayout: 'right' as const };
    const result = resolveOrganisationBranding(rightOnlyOrganisation, {
      primaryLogoMode: 'inherit', primaryLogoUrl: null, primaryLogoPath: null,
      secondaryLogoMode: 'custom', secondaryLogoUrl: 'https://example.com/dept-secondary.png', secondaryLogoPath: 'dept/secondary.png',
    }, 'dept-1');
    expect(result.brandingLeftLogoUrl).toBeNull();
    expect(result.brandingRightLogoUrl).toBe('https://example.com/dept-secondary.png');
    expect(result.brandingRightLogoPath).toBe('dept/secondary.png');
  });

  it('renders resolved department logos in the election email letterhead', () => {
    const resolved = resolveOrganisationBranding(organisation, {
      primaryLogoMode: 'custom', primaryLogoUrl: 'https://example.com/department-primary.png', primaryLogoPath: 'dept/primary.png',
      secondaryLogoMode: 'inherit', secondaryLogoUrl: null, secondaryLogoPath: null,
    }, 'dept-1');
    const html = renderElectionEmailBranding(resolved);
    expect(html).toContain('https://example.com/department-primary.png');
    expect(html).toContain('https://example.com/org-secondary.png');
    expect(html).toContain('Example Organisation');
    expect(html).toContain('info@example.com');
  });

  it('renders the resolved right-side logo when only the right slot is available', () => {
    const rightOnlyOrganisation = { ...organisation, brandingLogoLayout: 'right' as const };
    const resolved = resolveOrganisationBranding(rightOnlyOrganisation, {
      primaryLogoMode: 'inherit', primaryLogoUrl: null, primaryLogoPath: null,
      secondaryLogoMode: 'custom', secondaryLogoUrl: 'https://example.com/department-secondary.png', secondaryLogoPath: 'dept/secondary.png',
    }, 'dept-1');
    const html = renderElectionEmailBranding(resolved);
    expect(html).toContain('https://example.com/department-secondary.png');
    expect(html).not.toContain('https://example.com/org-primary.png');
  });
});
