import type { Election } from '@/lib/db/schema';

export type PdfBranding =
  | { mode: 'letterhead'; name: string; address?: string; phone?: string; email?: string; website?: string }
  | { mode: 'banner'; banner: { bytes: Uint8Array; contentType: 'image/png' | 'image/jpeg' } }
  | { mode: 'logos'; left?: { bytes: Uint8Array; contentType: 'image/png' | 'image/jpeg' }; right?: { bytes: Uint8Array; contentType: 'image/png' | 'image/jpeg' }; name?: string; address?: string; phone?: string; email?: string; website?: string };

async function loadImage(url: string | null) {
  if (!url) return undefined;
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Election branding image could not be loaded.');
  const contentType = response.headers.get('content-type')?.split(';')[0];
  if (contentType !== 'image/png' && contentType !== 'image/jpeg') throw new Error('Unsupported election branding image.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > 2 * 1024 * 1024) throw new Error('Election branding image is too large.');
  return { bytes, contentType } as const;
}

/** Downloads the election's already-validated assets for embedding in PDFs. */
export async function loadPdfBranding(election: Election): Promise<PdfBranding | undefined> {
  if (election.brandingMode === 'letterhead' && election.brandingOrgName) {
    return { mode: 'letterhead', name: election.brandingOrgName, address: election.brandingOrgAddress ?? undefined, phone: election.brandingOrgPhone ?? undefined, email: election.brandingOrgEmail ?? undefined, website: election.brandingOrgWebsite ?? undefined };
  }
  if (election.brandingMode === 'banner' && election.brandingBannerUrl) {
    const banner = await loadImage(election.brandingBannerUrl);
    return banner ? { mode: 'banner', banner } : undefined;
  }
  if (election.brandingMode === 'logos') {
    const [left, right] = await Promise.all([
      election.brandingLogoLayout === 'right' ? undefined : loadImage(election.brandingLeftLogoUrl),
      election.brandingLogoLayout === 'left' ? undefined : loadImage(election.brandingRightLogoUrl),
    ]);
    const identity = {
      name: election.brandingOrgName ?? undefined,
      address: election.brandingOrgAddress ?? undefined,
      phone: election.brandingOrgPhone ?? undefined,
      email: election.brandingOrgEmail ?? undefined,
      website: election.brandingOrgWebsite ?? undefined,
    };
    return left || right || identity.name ? { mode: 'logos', left, right, ...identity } : undefined;
  }
  return undefined;
}
