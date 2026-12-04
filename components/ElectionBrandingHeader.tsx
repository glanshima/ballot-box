import type { Election } from '@/lib/db/schema';

export function ElectionBrandingHeader({ election, className = '' }: { election: Pick<Election, 'title' | 'brandingMode' | 'brandingLogoLayout' | 'brandingBannerUrl' | 'brandingLeftLogoUrl' | 'brandingRightLogoUrl' | 'brandingOrgName' | 'brandingOrgAddress' | 'brandingOrgPhone' | 'brandingOrgEmail' | 'brandingOrgWebsite'>; className?: string }) {
  if (election.brandingMode === 'banner' && election.brandingBannerUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={election.brandingBannerUrl} alt={`${election.brandingOrgName || election.title} banner`} className={`mb-6 h-28 w-full rounded-xl object-cover sm:h-36 ${className}`} />;
  }
  if (election.brandingMode === 'letterhead') {
    const contacts = [election.brandingOrgPhone, election.brandingOrgEmail, election.brandingOrgWebsite].filter(Boolean);
    return (
      <header className={`mb-6 text-center ${className}`}>
        {election.brandingOrgName && <p className="text-2xl font-bold tracking-wide">{election.brandingOrgName}</p>}
        {election.brandingOrgAddress && <p className="mt-1 whitespace-pre-line text-sm">{election.brandingOrgAddress}</p>}
        {contacts.length > 0 && <p className="mt-1 text-sm">{contacts.join(' · ')}</p>}
      </header>
    );
  }
  if (election.brandingMode !== 'logos') return null;
  const contacts = [election.brandingOrgPhone, election.brandingOrgEmail, election.brandingOrgWebsite].filter(Boolean);
  return (
    <div className={`mb-6 grid min-h-20 grid-cols-[1fr_2fr_1fr] items-center gap-3 ${className}`}>
      <div className="flex justify-start">
        {election.brandingLogoLayout !== 'right' && election.brandingLeftLogoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={election.brandingLeftLogoUrl} alt={`${election.brandingOrgName || election.title} logo`} className="max-h-20 max-w-full object-contain" />
        ) : null}
      </div>
      <div className="text-center">
        {election.brandingOrgName && <p className="text-xl font-bold tracking-wide sm:text-2xl">{election.brandingOrgName}</p>}
        {election.brandingOrgAddress && <p className="mt-1 whitespace-pre-line text-xs sm:text-sm">{election.brandingOrgAddress}</p>}
        {contacts.length > 0 && <p className="mt-1 break-words text-xs sm:text-sm">{contacts.join(' · ')}</p>}
      </div>
      <div className="flex justify-end">
        {election.brandingLogoLayout !== 'left' && election.brandingRightLogoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={election.brandingRightLogoUrl} alt={`${election.brandingOrgName || election.title} logo`} className="max-h-20 max-w-full object-contain" />
        ) : null}
      </div>
    </div>
  );
}
