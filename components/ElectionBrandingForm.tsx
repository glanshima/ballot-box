'use client';

import { useState } from 'react';
import { ActionForm } from './ActionForm';
import { ImageUploader, type Uploaded } from './ImageUploader';
import { saveElectionBranding } from '@/lib/actions/elections';
import type { Election } from '@/lib/db/schema';
import { VoterHeader } from './VoterHeader';

export function ElectionBrandingForm({ election }: { election: Election }) {
  const [mode, setMode] = useState(election.brandingMode);
  const [layout, setLayout] = useState(election.brandingLogoLayout);
  const [orgName, setOrgName] = useState(election.brandingOrgName ?? '');
  const [orgAddress, setOrgAddress] = useState(election.brandingOrgAddress ?? '');
  const [orgPhone, setOrgPhone] = useState(election.brandingOrgPhone ?? '');
  const [orgEmail, setOrgEmail] = useState(election.brandingOrgEmail ?? '');
  const [orgWebsite, setOrgWebsite] = useState(election.brandingOrgWebsite ?? '');
  const [bannerUrl, setBannerUrl] = useState(election.brandingBannerUrl);
  const [leftLogoUrl, setLeftLogoUrl] = useState(election.brandingLeftLogoUrl);
  const [rightLogoUrl, setRightLogoUrl] = useState(election.brandingRightLogoUrl);
  const uploadCallback = (setter: (url: string | null) => void) => (upload: Uploaded) => setter(upload?.url ?? null);
  return (
    <ActionForm action={saveElectionBranding.bind(null, election.id)} className="space-y-5" submitLabel="Save branding">
      <div>
        <label className="label" htmlFor="brandingMode">Branding style</label>
        <select className="input" id="brandingMode" name="brandingMode" value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
          <option value="none">No election branding</option>
          <option value="banner">Banner across the top</option>
          <option value="logos">Logo(s), with optional association details</option>
          <option value="letterhead">Organization name and contact details</option>
        </select>
      </div>
      <div hidden={mode !== 'logos' && mode !== 'letterhead'} className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="brandingOrgName">Organization name</label>
          <input className="input" id="brandingOrgName" name="brandingOrgName" maxLength={160} value={orgName} onChange={(event) => setOrgName(event.target.value)} placeholder="Social or organization name" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="brandingOrgAddress">Address (optional)</label>
          <textarea className="input min-h-20" id="brandingOrgAddress" name="brandingOrgAddress" maxLength={300} value={orgAddress} onChange={(event) => setOrgAddress(event.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="brandingOrgPhone">Contact phone (optional)</label>
          <input className="input" id="brandingOrgPhone" name="brandingOrgPhone" maxLength={40} value={orgPhone} onChange={(event) => setOrgPhone(event.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="brandingOrgEmail">Contact email (optional)</label>
          <input className="input" type="email" id="brandingOrgEmail" name="brandingOrgEmail" maxLength={254} value={orgEmail} onChange={(event) => setOrgEmail(event.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="brandingOrgWebsite">Website (optional)</label>
          <input className="input" id="brandingOrgWebsite" name="brandingOrgWebsite" maxLength={200} value={orgWebsite} onChange={(event) => setOrgWebsite(event.target.value)} placeholder="https://example.org" />
        </div>
        <p className="hint sm:col-span-2">With one logo, it is centered; with two, they sit at the top left and right. The organization name and optional contact details are centered beneath, followed by a brand-color divider.</p>
      </div>
      <div hidden={mode !== 'logos'}>
        <label className="label" htmlFor="brandingLogoLayout">Logo placement</label>
        <select className="input" id="brandingLogoLayout" name="brandingLogoLayout" value={layout} onChange={(event) => setLayout(event.target.value as typeof layout)}>
          <option value="left">One logo, centered</option>
          <option value="right">One logo, centered</option>
          <option value="both">Two logos, left and right</option>
        </select>
        <p className="hint">Choose “Two logos, left and right” to place separate logos at both top corners. A single selected logo is centered.</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div hidden={mode !== 'banner'}>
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
          onChange={uploadCallback(setBannerUrl)}
        />
        </div>
        <div hidden={mode !== 'logos'}>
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
          onChange={uploadCallback(setLeftLogoUrl)}
        />
        </div>
        <div hidden={mode !== 'logos'}>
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
          onChange={uploadCallback(setRightLogoUrl)}
        />
        </div>
      </div>
      <section className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4" aria-label="Live branding preview">
        <h3 className="mb-3 text-sm font-semibold text-slate-800">Preview</h3>
        <div className="rounded-lg bg-white p-5"><VoterHeader title={election.title} brandingMode={mode} logoLayout={layout} bannerUrl={bannerUrl} leftLogoUrl={leftLogoUrl} rightLogoUrl={rightLogoUrl} orgName={orgName} orgAddress={orgAddress} orgPhone={orgPhone} orgEmail={orgEmail} orgWebsite={orgWebsite} /></div>
      </section>
    </ActionForm>
  );
}
