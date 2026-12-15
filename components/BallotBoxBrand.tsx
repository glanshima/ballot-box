'use client';

import Image from 'next/image';
import { BrandMark } from '@/components/landing/BrandMark';
import { useChristmasBranding } from '@/components/SeasonalBrandingProvider';

type Variant = 'landing' | 'admin' | 'login' | 'voter' | 'inline';

const seasonalSizes: Record<Variant, string> = {
  landing: 'w-[clamp(15rem,32vw,20rem)]',
  admin: 'w-32 sm:w-36',
  login: 'w-52 sm:w-56',
  voter: 'w-48 sm:w-56',
  inline: 'w-36',
};

export function BallotBoxBrand({ variant }: { variant: Variant }) {
  const christmas = useChristmasBranding();

  if (christmas) {
    return <Image src="/branding/ballotbox-christmas.png" alt="BallotBox Christmas logo with Santa hat" width={2180} height={947} priority sizes={variant === 'landing' ? '(max-width: 640px) 280px, 320px' : '(max-width: 640px) 208px, 224px'} className={`block h-auto max-w-full object-contain ${seasonalSizes[variant]}`} />;
  }

  if (variant === 'login') return <BrandMark className="h-10 w-10" />;
  if (variant === 'voter') {
    return <span className="flex flex-col items-center gap-1"><BrandMark className="h-16 w-16 rounded-xl bg-indigo-950 p-2" /><span className="text-sm font-bold text-indigo-950">BallotBox</span></span>;
  }
  if (variant === 'inline') return <span className="text-sm font-bold text-indigo-950">BallotBox</span>;
  if (variant === 'admin') {
    return <span className="flex items-center gap-2.5 text-base font-bold tracking-tight text-indigo-950"><BrandMark className="h-9 w-9 rounded-lg bg-indigo-950 p-1" /><span>BallotBox</span></span>;
  }
  return <span className="inline-flex items-center gap-3"><BrandMark className="h-12 w-12 drop-shadow-[0_6px_10px_rgba(10,42,102,0.18)] sm:h-14 sm:w-14" /><span className="font-display text-[1.9rem] font-extrabold tracking-[-0.04em] sm:text-[2.4rem]"><span className="text-brand-navy">Ballot</span><span className="text-brand-royal">Box</span></span></span>;
}
