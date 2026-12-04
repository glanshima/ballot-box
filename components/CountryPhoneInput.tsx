'use client';

import { useEffect, useId, useMemo, useState } from 'react';

export const COUNTRY_CALLING_CODES = [
  ['Nigeria', 'NG', '234'], ['Ghana', 'GH', '233'], ['Kenya', 'KE', '254'], ['South Africa', 'ZA', '27'], ['Uganda', 'UG', '256'], ['Tanzania', 'TZ', '255'], ['Rwanda', 'RW', '250'], ['Ethiopia', 'ET', '251'], ['Egypt', 'EG', '20'], ['Morocco', 'MA', '212'],
  ['United States', 'US', '1'], ['Canada', 'CA', '1'], ['United Kingdom', 'GB', '44'], ['Ireland', 'IE', '353'], ['France', 'FR', '33'], ['Germany', 'DE', '49'], ['Spain', 'ES', '34'], ['Italy', 'IT', '39'], ['Netherlands', 'NL', '31'], ['Belgium', 'BE', '32'], ['Switzerland', 'CH', '41'], ['Sweden', 'SE', '46'], ['Norway', 'NO', '47'], ['Denmark', 'DK', '45'], ['Portugal', 'PT', '351'], ['Poland', 'PL', '48'], ['Greece', 'GR', '30'], ['Turkey', 'TR', '90'], ['Ukraine', 'UA', '380'],
  ['India', 'IN', '91'], ['Pakistan', 'PK', '92'], ['Bangladesh', 'BD', '880'], ['Sri Lanka', 'LK', '94'], ['Nepal', 'NP', '977'], ['China', 'CN', '86'], ['Japan', 'JP', '81'], ['South Korea', 'KR', '82'], ['Singapore', 'SG', '65'], ['Malaysia', 'MY', '60'], ['Indonesia', 'ID', '62'], ['Philippines', 'PH', '63'], ['Thailand', 'TH', '66'], ['Vietnam', 'VN', '84'], ['United Arab Emirates', 'AE', '971'], ['Saudi Arabia', 'SA', '966'], ['Qatar', 'QA', '974'], ['Israel', 'IL', '972'],
  ['Australia', 'AU', '61'], ['New Zealand', 'NZ', '64'], ['Brazil', 'BR', '55'], ['Mexico', 'MX', '52'], ['Argentina', 'AR', '54'], ['Colombia', 'CO', '57'], ['Chile', 'CL', '56'], ['Jamaica', 'JM', '1876'],
] as const;

const countries = COUNTRY_CALLING_CODES;

function initialPhone(value: string, fallback: string) {
  const clean = value.trim();
  if (clean.startsWith('+')) {
    const country = [...countries].sort((a, b) => b[2].length - a[2].length).find((c) => clean.slice(1).startsWith(c[2]));
    if (country) return { iso: country[1], local: clean.slice(country[2].length + 1).replace(/\D/g, '') };
    return { iso: 'ZZ', local: clean.slice(1).replace(/\D/g, '') };
  }
  return { iso: countries.find((c) => c[2] === fallback)?.[1] ?? 'NG', local: clean };
}

export function CountryPhoneInput({
  id: suppliedId, name = 'phone', label, defaultValue = '', defaultCallingCode = '234', required = false, autoComplete = 'tel', onValueChange, layout = 'horizontal',
}: {
  id?: string; name?: string; label: string; defaultValue?: string; defaultCallingCode?: string; required?: boolean; autoComplete?: string; onValueChange?: (phone: string) => void; layout?: 'horizontal' | 'stacked';
}) {
  const generatedId = useId();
  const id = suppliedId ?? generatedId;
  const initial = useMemo(() => initialPhone(defaultValue, defaultCallingCode), [defaultValue, defaultCallingCode]);
  const [iso, setIso] = useState<string>(initial.iso);
  const [local, setLocal] = useState(initial.local);
  const country = countries.find((c) => c[1] === iso) ?? (['Other international number', 'ZZ', ''] as const);
  const digits = local.replace(/\D/g, '').replace(/^0+/, '');
  const e164 = digits ? `+${country[2]}${digits}` : '';
  useEffect(() => onValueChange?.(e164), [e164, onValueChange]);

  function updateLocal(raw: string) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('+')) {
      const match = [...countries].sort((a, b) => b[2].length - a[2].length).find((c) => trimmed.slice(1).startsWith(c[2]));
      if (match) {
        setIso(match[1]);
        setLocal(trimmed.slice(match[2].length + 1).replace(/\D/g, ''));
        return;
      }
      setIso('ZZ');
      setLocal(trimmed.slice(1).replace(/\D/g, ''));
      return;
    }
    setLocal(raw);
  }

  return <div className={`grid min-w-0 grid-cols-1 gap-3 ${layout === 'horizontal' ? 'sm:grid-cols-[minmax(8rem,1fr)_minmax(0,1fr)]' : ''}`}>
    <div className={layout === 'stacked' ? 'min-w-0' : 'grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] items-center gap-3 sm:block'}>
      <label className={`label ${layout === 'stacked' ? 'mb-1.5' : 'mb-0 sm:mb-1'}`} htmlFor={`${id}-country`}>{label} country</label>
      <select id={`${id}-country`} className="input min-w-0" value={iso} onChange={(e) => setIso(e.target.value)} aria-label={`${label} country code`}>
        <option value="ZZ">Other international number</option>
        {countries.map(([name, code, dial]) => <option key={`${code}-${dial}`} value={code}>{name} (+{dial})</option>)}
      </select>
    </div>
    <div className={layout === 'stacked' ? 'min-w-0' : 'grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] items-center gap-3 sm:block'}>
      <label className={`label ${layout === 'stacked' ? 'mb-1.5' : 'mb-0 sm:mb-1'}`} htmlFor={id}>{label}</label>
      <div className="flex min-w-0">
        <span className="inline-flex shrink-0 items-center rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 px-3 text-sm text-slate-700">{country[2] ? `+${country[2]}` : '+'}</span>
        <input id={id} type="tel" className="input min-w-0 flex-1 rounded-l-none" value={local} onChange={(e) => updateLocal(e.target.value)} autoComplete={autoComplete} required={required} inputMode="tel" placeholder={iso === 'ZZ' ? 'Country code and number' : undefined} />
      </div>
    </div>
    <input type="hidden" name={name} value={e164} />
  </div>;
}
