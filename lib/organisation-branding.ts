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
  const primary = department?.primaryLogoMode === 'hidden' ? null
    : department?.primaryLogoMode === 'custom' ? department.primaryLogoUrl
    : organisation.brandingLogoLayout === 'right' ? null : organisation.logoUrl;
  const primaryPath = department?.primaryLogoMode === 'hidden' ? null
    : department?.primaryLogoMode === 'custom' ? department.primaryLogoPath
    : organisation.brandingLogoLayout === 'right' ? null : organisation.logoPath;
  const secondary = department?.secondaryLogoMode === 'hidden' ? null
    : department?.secondaryLogoMode === 'custom' ? department.secondaryLogoUrl
    : organisation.brandingLogoLayout === 'left' ? null : organisation.secondaryLogoUrl;
  const secondaryPath = department?.secondaryLogoMode === 'hidden' ? null
    : department?.secondaryLogoMode === 'custom' ? department.secondaryLogoPath
    : organisation.brandingLogoLayout === 'left' ? null : organisation.secondaryLogoPath;

  const brandingLeftLogoUrl = primary || null;
  const brandingLeftLogoPath = primary ? primaryPath : null;
  const brandingRightLogoUrl = secondary || null;
  const brandingRightLogoPath = secondary ? secondaryPath : null;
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
