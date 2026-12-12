'use client';

import type { Election } from '@/lib/db/schema';
import { VoterHeader } from './VoterHeader';

/** Read-only display of the branding snapshot assigned when the election was created. */
export function ElectionBrandingForm({ election }: { election: Election }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <VoterHeader
        title={election.title}
        brandingMode={election.brandingMode}
        logoLayout={election.brandingLogoLayout}
        bannerUrl={election.brandingBannerUrl}
        leftLogoUrl={election.brandingLeftLogoUrl}
        rightLogoUrl={election.brandingRightLogoUrl}
        orgName={election.brandingOrgName}
        orgAddress={election.brandingOrgAddress}
        orgPhone={election.brandingOrgPhone}
        orgEmail={election.brandingOrgEmail}
        orgWebsite={election.brandingOrgWebsite}
      />
      <p className="text-center text-xs text-slate-500">Saved election branding snapshot</p>
    </div>
  );
}
