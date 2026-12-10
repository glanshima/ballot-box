'use client';

import { useState } from 'react';
import type { ElectionResults } from '@/lib/results';
import type { PublishedRunoffPosition } from '@/lib/runoff-results';
import { ExportResults } from './ExportResults';
import { ResultsImageExport } from './ResultsImageExport';

export function ResultsExportPanel(props: {
  electionId: string; title: string; results: ElectionResults; runoffs: PublishedRunoffPosition[];
  hash: string; status: string; publishedAt: string | null; timezone: string; orgName?: string | null;
}) {
  const [layout, setLayout] = useState<'photos' | 'compact'>('photos');
  return <section className="space-y-3" aria-label="Results exports">
    <div className="card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-bold text-slate-900">Export layout</h2><p className="hint">Choose how candidate names and photos appear in the PDF and image exports.</p></div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1" role="group" aria-label="Export layout">
          <button type="button" aria-pressed={layout === 'photos'} onClick={() => setLayout('photos')} className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${layout === 'photos' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>With Photos</button>
          <button type="button" aria-pressed={layout === 'compact'} onClick={() => setLayout('compact')} className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${layout === 'compact' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>Compact List</button>
        </div>
      </div>
    </div>
    <ExportResults electionId={props.electionId} layout={layout} />
    <ResultsImageExport title={props.title} results={props.results} runoffs={props.runoffs} hash={props.hash} status={props.status} publishedAt={props.publishedAt} timezone={props.timezone} orgName={props.orgName} layout={layout} />
  </section>;
}
