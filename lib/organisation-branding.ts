export type OrganisationBrandingSource = {
  id?: string;
  brandingMode: 'none' | 'banner' | 'logos' | 'letterhead';
  brandingLogoLayout: 'left' | 'right' | 'both';
  brandingBannerUrl: string | null;
  brandingBannerPath: string | null;
  logoUrl: string | null;
  logoPath: string | null;
  secondaryLogoUrl: string | null;
  secondaryLogoPath: string | null;
  name: string;
  address: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  brandingWebsite: string | null;
};

export type DepartmentBrandingSource = {
  primaryLogoMode: 'inherit' | 'custom' | 'hidden';
  primaryLogoUrl: string | null;
  primaryLogoPath: string | null;
  secondaryLogoMode: 'inherit' | 'custom' | 'hidden';
  secondaryLogoUrl: string | null;
  secondaryLogoPath: string | null;
};

export function resolveOrganisationBranding(
  organisation: OrganisationBrandingSource,
  department: DepartmentBrandingSource | null,
  departmentId: string | null,
) {
  const primaryUrl = department?.primaryLogoMode === 'hidden' ? null
    : department?.primaryLogoMode === 'custom' ? department.primaryLogoUrl
    : organisation.logoUrl;
  const primaryPath = department?.primaryLogoMode === 'hidden' ? null
    : department?.primaryLogoMode === 'custom' ? department.primaryLogoPath
    : organisation.logoPath;
  const secondaryUrl = department?.secondaryLogoMode === 'hidden' ? null
    : department?.secondaryLogoMode === 'custom' ? department.secondaryLogoUrl
    : organisation.secondaryLogoUrl;
  const secondaryPath = department?.secondaryLogoMode === 'hidden' ? null
    : department?.secondaryLogoMode === 'custom' ? department.secondaryLogoPath
    : organisation.secondaryLogoPath;

  // The primary logo follows the organisation's configured primary position.
  // The secondary logo is rendered only when the configured layout is "both".
  const brandingLeftLogoUrl = organisation.brandingLogoLayout === 'right' ? null : primaryUrl;
  const brandingLeftLogoPath = brandingLeftLogoUrl ? primaryPath : null;
  const brandingRightLogoUrl = organisation.brandingLogoLayout === 'right'
    ? primaryUrl
    : organisation.brandingLogoLayout === 'both' ? secondaryUrl : null;
  const brandingRightLogoPath = brandingRightLogoUrl
    ? organisation.brandingLogoLayout === 'right' ? primaryPath : secondaryPath
    : null;
  const layout = brandingLeftLogoUrl && brandingRightLogoUrl ? 'both'
    : brandingRightLogoUrl ? 'right' : 'left';

  return {
    departmentId,
    brandingMode: organisation.brandingMode,
    brandingLogoLayout: layout as 'left' | 'right' | 'both',
    brandingBannerUrl: organisation.brandingBannerUrl,
    brandingBannerPath: organisation.brandingBannerPath,
    brandingLeftLogoUrl,
    brandingLeftLogoPath,
    brandingRightLogoUrl,
    brandingRightLogoPath,
    brandingOrgName: organisation.name,
    brandingOrgAddress: organisation.address,
    brandingOrgPhone: organisation.contactPhone,
    brandingOrgEmail: organisation.contactEmail,
    brandingOrgWebsite: organisation.brandingWebsite,
  };
}
