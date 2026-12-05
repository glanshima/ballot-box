'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

type Tab = { href: string; label: string; badge?: number };
type Group = { label: string; tabs: Tab[] };
type Checklist = { options: number; voters: number; optionsReady: boolean; detailsReady: boolean; launchReady: boolean; missingPositions: string[] };

export function TabNav({ base, groups, draftChecklist }: { base: string; groups: Group[]; draftChecklist?: Checklist }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const activeRef = useRef<HTMLAnchorElement>(null);
  const activeGroupIndex = useMemo(() => groups.findIndex((g) => g.tabs.some((tab) => {
    const [path, query] = tab.href.split('?');
    const expectedPath = `${base}${path}` || base;
    const expectedSection = new URLSearchParams(query ?? '').get('section');
    return pathname === expectedPath && (params.get('section') ?? null) === expectedSection;
  })), [base, groups, params, pathname]);
  const [selectedGroup, setSelectedGroup] = useState(Math.max(0, activeGroupIndex));
  useEffect(() => setSelectedGroup(Math.max(0, activeGroupIndex)), [activeGroupIndex]);
  useEffect(() => { activeRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [activeGroupIndex, pathname, params]);
  useEffect(() => {
    if (params.get('section') !== 'branding') return;
    requestAnimationFrame(() => document.getElementById('branding')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [pathname, params]);

  const group = groups[selectedGroup] ?? groups[0];
  if (!group) return null;
  const activeTab = group.tabs.find((tab) => {
    const [path, query] = tab.href.split('?');
    return pathname === `${base}${path}` && (params.get('section') ?? null) === new URLSearchParams(query ?? '').get('section');
  });
  const pathFor = (href: string) => `${base}${href}`;

  return <div className="mb-6">
    <nav aria-label="Election groups" className="grid grid-cols-4 gap-1 rounded-surface border border-slate-200 bg-white p-1">
      {groups.map((g, i) => {
        const count = g.tabs.reduce((n, tab) => n + (tab.badge ?? 0), 0);
        return <button key={g.label} type="button" aria-current={selectedGroup === i ? 'page' : undefined} onClick={() => { setSelectedGroup(i); router.push(pathFor(g.tabs[0]?.href ?? '')); }} className={`min-h-11 rounded-full px-2 text-xs font-semibold sm:text-sm ${selectedGroup === i ? 'bg-indigo-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
          {g.label}{count > 0 && <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-950">{count}</span>}
        </button>;
      })}
    </nav>
    <nav aria-label={`${group.label} pages`} className="tab-scroll mt-2 border-b border-slate-200">
      {group.tabs.map((tab) => {
        const active = activeTab?.href === tab.href;
        return <Link key={tab.href} ref={active ? activeRef : undefined} href={pathFor(tab.href)} aria-current={active ? 'page' : undefined} className="tab">
          {tab.label}{tab.badge ? <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-950">{tab.badge}</span> : null}
        </Link>;
      })}
    </nav>
    {draftChecklist && selectedGroup === 0 && <ol className="mt-4 grid gap-2 sm:grid-cols-5" aria-label="Draft checklist">
      {[
        { label: 'Details', href: '', ready: draftChecklist.detailsReady, detail: draftChecklist.detailsReady ? 'Saved' : 'Review required details' },
        { label: 'Candidates', href: '/options', ready: draftChecklist.optionsReady, detail: `${draftChecklist.options} added${draftChecklist.missingPositions.length ? ` · missing: ${draftChecklist.missingPositions.join(', ')}` : ''}` },
        { label: 'Voters', href: '/voters', ready: draftChecklist.voters > 0, detail: `${draftChecklist.voters} added` },
        { label: 'Delivery', href: '/access', ready: false, detail: 'Review settings' },
        { label: 'Launch', href: '#status', ready: draftChecklist.launchReady, detail: draftChecklist.launchReady ? 'Ready to launch' : 'Complete the remaining setup' },
      ].map((item, i) => <li key={item.label}><Link href={item.href.startsWith('#') ? `${base}${item.href}` : pathFor(item.href)} className="block rounded-control border border-slate-200 bg-white p-3 text-sm hover:border-indigo-300">
        <span className="flex items-center gap-2 font-semibold"><span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${item.ready ? 'bg-stamp-soft text-stamp-ink' : 'bg-amber-50 text-amber-900'}`}>{item.ready && i < 4 ? '✓' : i + 1}</span>{item.label}</span><span className="mt-1 block pl-8 text-xs text-slate-600">{item.detail}</span>
      </Link></li>)}
    </ol>}
  </div>;
}
