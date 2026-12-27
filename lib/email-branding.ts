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

function logoImage(url: string, alt: string, maxWidth = 96, maxHeight = 76): string {
  const safeUrl = safeWebUrl(url);
  if (!safeUrl) return '';
  return `<img src="${esc(safeUrl)}" alt="${esc(alt)}" width="${maxWidth}" style="display:block;width:auto;height:auto;max-width:${maxWidth}px;max-height:${maxHeight}px;margin:0 auto;border:0;outline:none;text-decoration:none;" />`;
}

function contactLine(branding: ElectionEmailBranding): string {
  const items: string[] = [];
  if (branding.brandingOrgPhone) {
    items.push(`<span>${esc(branding.brandingOrgPhone.trim())}</span>`);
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
      ? `<div style="font:13px/1.5 Arial,sans-serif;color:#64748b;text-align:center;white-space:pre-line;overflow-wrap:anywhere;margin-top:3px;">${esc(address)}</div>`
      : '',
    contactLine(branding),
  ].join('');
}

function organisationIdentity(branding: ElectionEmailBranding): string {
  const name = branding.brandingOrgName?.trim();
  const title = name
    ? `<div style="font:bold 18px/1.3 Arial,sans-serif;color:#172554;text-align:center;margin:0 0 3px;overflow-wrap:anywhere;">${esc(name)}</div>`
    : '';
  return `${title}${organisationDetails(branding)}`;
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

  const name = branding.brandingOrgName?.trim() || 'Organization';
  const leftUrl = safeWebUrl(branding.brandingLeftLogoUrl);
  const rightUrl = safeWebUrl(branding.brandingRightLogoUrl);
  const identity = organisationIdentity(branding);

  // The two-logo letterhead keeps the organisation identity in the centre column.
  // Fixed, conservative logo columns and a fluid centre column work in common email clients.
  if (mode === 'letterhead' || (mode === 'logos' && branding.brandingLogoLayout === 'both' && leftUrl && rightUrl)) {
    if (leftUrl && rightUrl) {
      return `<tr><td align="center" style="padding:0 0 18px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;">
          <tr>
            <td width="20%" align="center" valign="middle" style="width:20%;padding:4px 2px;">${logoImage(leftUrl, `${name} primary logo`, 88, 72)}</td>
            <td width="60%" align="center" valign="middle" style="width:60%;padding:4px 6px;text-align:center;overflow-wrap:anywhere;">${identity}</td>
            <td width="20%" align="center" valign="middle" style="width:20%;padding:4px 2px;">${logoImage(rightUrl, `${name} secondary logo`, 88, 72)}</td>
          </tr>
        </table>
        <div style="height:0;border-top:2px solid #4338ca;margin-top:16px;"></div>
      </td></tr>`;
    }

    const singleLogo = leftUrl || rightUrl;
    return `<tr><td align="center" style="padding:0 0 18px;text-align:center;">
      ${singleLogo ? `<div style="margin:0 auto 10px;">${logoImage(singleLogo, `${name} logo`, 112, 76)}</div>` : ''}
      ${identity}
      <div style="height:0;border-top:2px solid #4338ca;margin-top:16px;"></div>
    </td></tr>`;
  }

  const layout = branding.brandingLogoLayout ?? 'left';
  const selected = layout === 'right' ? [rightUrl] : [leftUrl];
  const logo = selected[0] ? logoImage(selected[0], `${name} logo`, 112, 76) : '';
  return `<tr><td align="center" style="padding:0 0 18px;text-align:center;">
    ${logo ? `<div style="margin:0 auto 10px;">${logo}</div>` : ''}
    ${identity}
    <div style="height:0;border-top:2px solid #4338ca;margin-top:16px;"></div>
  </td></tr>`;
}

/** Platform identity used when an email is generated by Ballot Box itself. */
export function renderPlatformEmailBranding(): string {
  return `<tr><td align="center" style="padding:24px 24px 0;text-align:center;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td align="center">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" role="img" aria-label="BallotBox logo" style="display:block;margin:0 auto;">
        <rect x="18.5" y="1.5" width="12" height="15" rx="1.6" fill="#FFFFFF" transform="rotate(6 24.5 9)" />
        <path d="m21.6 9.1 2.4 2.4 4.6-4.5" fill="none" stroke="#1B4DD8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M24 15.5 41.5 25 24 34.5 6.5 25 24 15.5Z" fill="#3B76E8" />
        <path d="M6.5 25 24 34.5V45L6.5 35.5V25Z" fill="#0A2A66" />
        <path d="M41.5 25 24 34.5V45L41.5 35.5V25Z" fill="#1B4DD8" />
      </svg>
      <div style="font:bold 22px/1.25 Arial,Helvetica,sans-serif;letter-spacing:-.5px;color:#0A2A66;margin-top:5px;">Ballot<span style="color:#1B4DD8;">Box</span></div>
    </td></tr></table>
    <div style="height:0;border-top:2px solid #4338ca;margin-top:18px;"></div>
  </td></tr>`;
}

/** Consistent, table-based email frame for broad email-client compatibility. */
export function renderElectionEmailShell(content: string, branding?: ElectionEmailBranding): string {
  const header = branding === undefined ? renderPlatformEmailBranding() : renderElectionEmailBranding(branding);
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
