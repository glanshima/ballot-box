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
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function safeWebUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function logoImage(url: string, alt: string): string {
  const safeUrl = safeWebUrl(url);
  if (!safeUrl) return '';
  return `<img src="${esc(safeUrl)}" alt="${esc(alt)}" width="112" style="display:block;width:auto;height:auto;max-width:112px;max-height:76px;margin:0 auto;border:0;outline:none;text-decoration:none;" />`;
}

function contactLine(branding: ElectionEmailBranding): string {
  const items: string[] = [];
  if (branding.brandingOrgPhone) {
    const phone = branding.brandingOrgPhone.trim();
    items.push(`<span>${esc(phone)}</span>`);
  }
  if (branding.brandingOrgEmail) {
    const email = branding.brandingOrgEmail.trim();
    items.push(`<a href="mailto:${esc(email)}" style="color:#64748b;text-decoration:none;">${esc(email)}</a>`);
  }
  const website = safeWebUrl(branding.brandingOrgWebsite);
  if (website) {
    items.push(`<a href="${esc(website)}" style="color:#64748b;text-decoration:none;">${esc(branding.brandingOrgWebsite!.trim())}</a>`);
  }
  return items.length
    ? `<div style="font:12px/1.6 Arial,sans-serif;color:#64748b;text-align:center;word-break:break-word;margin-top:3px;">${items.join(' &nbsp;|&nbsp; ')}</div>`
    : '';
}

function organisationDetails(branding: ElectionEmailBranding): string {
  const address = branding.brandingOrgAddress?.trim();
  return [
    address
      ? `<div style="font:13px/1.5 Arial,sans-serif;color:#64748b;text-align:center;white-space:pre-line;margin-top:3px;">${esc(address)}</div>`
      : '',
    contactLine(branding),
  ].join('');
}

/**
 * Shared election identity header. The selected mode is authoritative:
 * "none" never renders election branding, even when old asset fields remain saved.
 */
export function renderElectionEmailBranding(branding: ElectionEmailBranding): string {
  const mode = branding.brandingMode ?? 'none';
  if (mode === 'none') return '';

  if (mode === 'banner') {
    const bannerUrl = safeWebUrl(branding.brandingBannerUrl);
    if (!bannerUrl) return '';
    return `<tr><td align="center" style="padding:0 0 20px;">
      <img src="${esc(bannerUrl)}" alt="${esc(branding.brandingOrgName || 'Organization')} banner" width="552" style="display:block;width:100%;max-width:552px;height:auto;max-height:160px;object-fit:cover;border:0;" />
      <div style="height:0;border-top:2px solid #4338ca;margin-top:18px;"></div>
    </td></tr>`;
  }

  const name = branding.brandingOrgName?.trim();
  const identity = name
    ? `<div style="font:bold 20px/1.3 Arial,sans-serif;color:#172554;text-align:center;margin:0 0 3px;word-break:break-word;">${esc(name)}</div>`
    : '';
  const details = organisationDetails(branding);

  if (mode === 'letterhead') {
    // Letterhead always uses one centered logo above a centered organisation identity.
    const centeredLogo = safeWebUrl(branding.brandingLeftLogoUrl) || safeWebUrl(branding.brandingRightLogoUrl);
    const logo = centeredLogo ? logoImage(centeredLogo, `${name || 'Organization'} logo`) : '';
    return `<tr><td align="center" style="padding:0 0 18px;text-align:center;">
      ${logo ? `<div style="margin:0 auto 12px;">${logo}</div>` : ''}
      ${identity}
      ${details}
      <div style="height:0;border-top:2px solid #4338ca;margin-top:16px;"></div>
    </td></tr>`;
  }

  // "logos" mode respects the chosen position exactly; it never substitutes an unselected logo.
  const layout = branding.brandingLogoLayout ?? 'left';
  const selected = layout === 'both'
    ? [branding.brandingLeftLogoUrl, branding.brandingRightLogoUrl]
    : layout === 'right'
      ? [branding.brandingRightLogoUrl]
      : [branding.brandingLeftLogoUrl];
  const logos = selected.filter((url): url is string => !!url).map((url, index) =>
    logoImage(url, `${name || 'Organization'} logo ${index + 1}`),
  ).filter(Boolean);
  const logoMarkup = logos.length > 1
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="50%" align="left" valign="middle">${logos[0]}</td><td width="50%" align="right" valign="middle">${logos[1]}</td></tr></table>`
    : logos.length === 1
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="${layout === 'right' ? 'right' : 'left'}" valign="middle">${logos[0]}</td></tr></table>`
      : '';
  return `<tr><td align="center" style="padding:0 0 18px;text-align:center;">
    ${logoMarkup}
    ${identity}
    ${details}
    <div style="height:0;border-top:2px solid #4338ca;margin-top:16px;"></div>
  </td></tr>`;
}

/** Consistent, table-based email frame for broad email-client compatibility. */
export function renderElectionEmailShell(content: string, branding?: ElectionEmailBranding): string {
  const header = branding ? renderElectionEmailBranding(branding) : '';
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f1f5f9;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f5f9">
      <tr><td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
          ${header}
          <tr><td style="padding:24px;font-family:Arial,Helvetica,sans-serif;color:#0f172a;font-size:15px;line-height:1.65;">
            ${content}
            <p style="margin:26px 0 0;padding-top:14px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.5;">This is an automated message from Ballot Box. Please do not reply to this email.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body></html>`;
}

/** Accessible, email-client-safe call-to-action button. Returns an empty string for unsafe URLs. */
export function renderEmailButton(label: string, href: string | undefined): string {
  const safeHref = safeWebUrl(href);
  if (!safeHref) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0;"><tr><td align="center" bgcolor="#4338ca" style="border-radius:7px;">
    <a href="${esc(safeHref)}" style="display:inline-block;padding:13px 22px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:7px;">${esc(label)}</a>
  </td></tr></table>`;
}
