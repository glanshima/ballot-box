import { BrandMark } from '@/components/landing/BrandMark';

/* Election branding is stored in the existing blob store; keep native img rendering for those remote URLs. */
/* eslint-disable @next/next/no-img-element */

export type VoterBranding = {
  brandingMode?: 'none' | 'banner' | 'logos' | 'letterhead';
  logoLayout?: 'left' | 'right' | 'both';
  bannerUrl?: string | null;
  leftLogoUrl?: string | null;
  rightLogoUrl?: string | null;
  orgName?: string | null;
  orgAddress?: string | null;
  orgPhone?: string | null;
  orgEmail?: string | null;
  orgWebsite?: string | null;
};

type Props = VoterBranding & { title: string; className?: string };

export function VoterHeader({ title, brandingMode = 'none', logoLayout = 'left', bannerUrl, leftLogoUrl, rightLogoUrl, orgName, orgAddress, orgPhone, orgEmail, orgWebsite, className = '' }: Props) {
  const chosen = logoLayout === 'both'
    ? [leftLogoUrl, rightLogoUrl]
    : logoLayout === 'right'
      ? [rightLogoUrl]
      : [leftLogoUrl];
  const logos = (chosen.some(Boolean) ? chosen : [leftLogoUrl, rightLogoUrl]).filter((url): url is string => !!url);
  const hasBranding = !!(orgName || logos.length || (brandingMode === 'banner' && bannerUrl) || brandingMode === 'letterhead');
  const contacts = [orgPhone, orgEmail, orgWebsite].filter(Boolean);
  const showLogos = (brandingMode === 'logos' || brandingMode === 'letterhead' || brandingMode === 'none') && logos.length > 0;
  const pairedLogoHeading = showLogos && logos.length > 1 && !!orgName;

  return <header className={`mb-6 text-center ${className}`}>
    {brandingMode === 'banner' && bannerUrl ? <img src={bannerUrl} alt={`${orgName || title} banner`} className="mb-3 block h-24 w-full rounded-surface object-cover sm:h-32" decoding="async" /> : null}
    {pairedLogoHeading ? (
      <div className="mb-2 grid min-h-16 grid-cols-[5rem_minmax(0,1fr)_5rem] items-center gap-2">
        <span className="flex h-16 w-20 items-center justify-center">
          <img src={logos[0]} alt={`${orgName} logo`} className="max-h-16 max-w-20 object-contain" decoding="async" />
        </span>
        <p className="min-w-0 text-xl font-bold leading-tight text-indigo-950 sm:text-2xl">{orgName}</p>
        <span className="flex h-16 w-20 items-center justify-center">
          <img src={logos[1]} alt={`${orgName} logo`} className="max-h-16 max-w-20 object-contain" decoding="async" />
        </span>
      </div>
    ) : showLogos ? (
      <div className={`mb-2 flex min-h-16 items-center ${logos.length > 1 ? 'justify-between' : 'justify-center'}`}>
        {logos.map((url) => <span key={url} className="flex h-16 w-20 items-center justify-center"><img src={url} alt={`${orgName || 'Association'} logo`} className="max-h-16 max-w-20 object-contain" decoding="async" /></span>)}
      </div>
    ) : null}
    {!hasBranding ? <div className="mb-2 flex justify-center"><BrandMark className="h-16 w-16 rounded-xl bg-indigo-950 p-2" /></div> : null}
    {orgName && !pairedLogoHeading ? <p className="text-xl font-bold leading-tight text-indigo-950 sm:text-2xl">{orgName}</p> : !hasBranding ? <p className="text-sm font-bold text-indigo-950">BallotBox</p> : null}
    {brandingMode === 'letterhead' || brandingMode === 'logos' ? <>
      {orgAddress ? <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">{orgAddress}</p> : null}
      {contacts.length > 0 ? <p className="mt-1 break-words text-xs leading-relaxed text-slate-600">{contacts.join(' · ')}</p> : null}
    </> : null}
    {hasBranding ? <div className="my-3 border-t-2 border-indigo-700" aria-hidden="true" /> : null}
    <p className={`${orgName || logos.length || bannerUrl ? 'mt-2' : 'mt-1'} text-sm font-semibold leading-snug text-slate-700 sm:text-base`}>{title}</p>
  </header>;
}
