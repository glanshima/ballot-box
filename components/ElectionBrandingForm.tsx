import { ActionForm } from './ActionForm';
import { ImageUploader } from './ImageUploader';
import { saveElectionBranding } from '@/lib/actions/elections';
import type { Election } from '@/lib/db/schema';

export function ElectionBrandingForm({ election }: { election: Election }) {
  return (
    <ActionForm action={saveElectionBranding.bind(null, election.id)} className="space-y-5" submitLabel="Save branding">
      <div>
        <label className="label" htmlFor="brandingMode">Branding style</label>
        <select className="input" id="brandingMode" name="brandingMode" defaultValue={election.brandingMode}>
          <option value="none">No election branding</option>
          <option value="banner">Banner across the top</option>
          <option value="logos">Logo(s), with optional association details</option>
          <option value="letterhead">Organization name and contact details</option>
        </select>
      </div>
      <div className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="brandingOrgName">Organization name</label>
          <input className="input" id="brandingOrgName" name="brandingOrgName" maxLength={160} defaultValue={election.brandingOrgName ?? ''} placeholder="Social or organization name" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="brandingOrgAddress">Address (optional)</label>
          <textarea className="input min-h-20" id="brandingOrgAddress" name="brandingOrgAddress" maxLength={300} defaultValue={election.brandingOrgAddress ?? ''} />
        </div>
        <div>
          <label className="label" htmlFor="brandingOrgPhone">Contact phone (optional)</label>
          <input className="input" id="brandingOrgPhone" name="brandingOrgPhone" maxLength={40} defaultValue={election.brandingOrgPhone ?? ''} />
        </div>
        <div>
          <label className="label" htmlFor="brandingOrgEmail">Contact email (optional)</label>
          <input className="input" type="email" id="brandingOrgEmail" name="brandingOrgEmail" maxLength={254} defaultValue={election.brandingOrgEmail ?? ''} />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="brandingOrgWebsite">Website (optional)</label>
          <input className="input" id="brandingOrgWebsite" name="brandingOrgWebsite" maxLength={200} defaultValue={election.brandingOrgWebsite ?? ''} placeholder="https://example.org" />
        </div>
        <p className="hint sm:col-span-2">With logo branding, these details appear centered between the logos. Letterhead branding displays them centered above the election and form titles.</p>
      </div>
      <div>
        <label className="label" htmlFor="brandingLogoLayout">Logo placement</label>
        <select className="input" id="brandingLogoLayout" name="brandingLogoLayout" defaultValue={election.brandingLogoLayout}>
          <option value="left">One logo, top left</option>
          <option value="right">One logo, top right</option>
          <option value="both">Two logos, left and right</option>
        </select>
        <p className="hint">Choose a logo branding style above to use this placement.</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <ImageUploader
          kind="branding"
          electionId={election.id}
          label="Election banner"
          hint="JPEG or PNG; minimum 1600 × 400 px. It fills the top of the form and PDF reports."
          urlName="brandingBannerUrl"
          pathName="brandingBannerPath"
          initialUrl={election.brandingBannerUrl}
          initialPath={election.brandingBannerPath}
          previewFit="cover"
        />
        <ImageUploader
          kind="branding"
          electionId={election.id}
          label="Left logo"
          hint="JPEG or PNG; minimum 120 × 60 px. PNG transparency is retained."
          urlName="brandingLeftLogoUrl"
          pathName="brandingLeftLogoPath"
          initialUrl={election.brandingLeftLogoUrl}
          initialPath={election.brandingLeftLogoPath}
          previewFit="contain"
        />
        <ImageUploader
          kind="branding"
          electionId={election.id}
          label="Right logo"
          hint="JPEG or PNG; minimum 120 × 60 px. PNG transparency is retained."
          urlName="brandingRightLogoUrl"
          pathName="brandingRightLogoPath"
          initialUrl={election.brandingRightLogoUrl}
          initialPath={election.brandingRightLogoPath}
          previewFit="contain"
        />
      </div>
    </ActionForm>
  );
}
