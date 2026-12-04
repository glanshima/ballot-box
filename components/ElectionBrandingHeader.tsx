import type { Election } from '@/lib/db/schema';
import { VoterHeader } from './VoterHeader';

export function ElectionBrandingHeader({ election, className = '' }: { election: Pick<Election, 'title' | 'brandingMode' | 'brandingLogoLayout' | 'brandingBannerUrl' | 'brandingLeftLogoUrl' | 'brandingRightLogoUrl' | 'brandingOrgName' | 'brandingOrgAddress' | 'brandingOrgPhone' | 'brandingOrgEmail' | 'brandingOrgWebsite'>; className?: string }) {
  return <VoterHeader title={election.title} brandingMode={election.brandingMode} logoLayout={election.brandingLogoLayout} bannerUrl={election.brandingBannerUrl} leftLogoUrl={election.brandingLeftLogoUrl} rightLogoUrl={election.brandingRightLogoUrl} orgName={election.brandingOrgName} orgAddress={election.brandingOrgAddress} orgPhone={election.brandingOrgPhone} orgEmail={election.brandingOrgEmail} orgWebsite={election.brandingOrgWebsite} className={className} />;
}
