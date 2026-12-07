export type ElectionEmailBranding = {
  brandingMode?: 'none' | 'banner' | 'logos' | 'letterhead' | null;
  brandingLogoLayout?: 'left' | 'right' | 'both' | null;
  brandingBannerUrl?: string | null;
  brandingLeftLogoUrl?: string | null;
  brandingRightLogoUrl?: string | null;
  brandingOrgName?: string | null;
  brandingOrgAddress?: string | null;
  brandingOrgPhone?: string | null;
  brandingOrgEmail?: string | null;
  brandingOrgWebsite?: string | null;
};

const esc = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/** Shared inline-styled header for election emails; styles are inline for email-client support. */
export function renderElectionEmailBranding(branding: ElectionEmailBranding): string {
  const mode = branding.brandingMode ?? 'none';
  const layout = branding.brandingLogoLayout ?? 'left';
  const selected = layout === 'both'
    ? [branding.brandingLeftLogoUrl, branding.brandingRightLogoUrl]
    : layout === 'right'
      ? [branding.brandingRightLogoUrl]
      : [branding.brandingLeftLogoUrl];
  const logos = (selected.some(Boolean) ? selected : [branding.brandingLeftLogoUrl, branding.brandingRightLogoUrl])
    .filter((url): url is string => !!url);
  const showBanner = mode === 'banner' && !!branding.brandingBannerUrl;
  const showLogos = (mode === 'logos' || mode === 'letterhead' || mode === 'none') && logos.length > 0;
  const hasBranding = showBanner || showLogos || mode === 'letterhead' || !!branding.brandingOrgName;
  if (!hasBranding) return '';

  const logo = (url: string) => `<img src="${esc(url)}" alt="${esc(branding.brandingOrgName || 'Organization')} logo" width="80" height="64" style="display:block;width:80px;height:64px;object-fit:contain;border:0;" />`;
  const banner = showBanner
    ? `<img src="${esc(branding.brandingBannerUrl!)}" alt="${esc(branding.brandingOrgName || 'Organization')} banner" style="display:block;width:100%;max-height:160px;object-fit:cover;border:0;margin:0 0 14px;" />`
    : '';
  const logoRow = showLogos
    ? logos.length > 1
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px;"><tr><td align="left" valign="middle">${logo(logos[0]!)}</td><td align="right" valign="middle">${logo(logos[1]!)}</td></tr></table>`
      : `<div style="text-align:center;margin:0 0 10px;">${logo(logos[0]!)}</div>`
    : '';
  const details = mode === 'logos' || mode === 'letterhead'
    ? [branding.brandingOrgAddress, branding.brandingOrgPhone, branding.brandingOrgEmail, branding.brandingOrgWebsite]
      .filter((value): value is string => !!value)
      .map((value) => esc(value).replace(/\n/g, '<br>'))
      .map((value) => `<div style="font:13px/1.5 Arial,sans-serif;color:#64748b;">${value}</div>`)
      .join('')
    : '';

  return `<div style="width:100%;margin:0 0 20px;text-align:center;">${banner}${logoRow}` +
    (branding.brandingOrgName ? `<div style="font:bold 20px/1.3 Arial,sans-serif;color:#172554;margin:0 0 4px;">${esc(branding.brandingOrgName)}</div>` : '') +
    details +
    `<div role="presentation" style="height:0;border-top:3px solid #4338ca;margin:14px 0 0;"></div></div>`;
}
