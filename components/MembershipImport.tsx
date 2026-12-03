'use client';

import { useState } from 'react';
import { importMemberships, previewMemberships, type MembershipPreview } from '@/lib/actions/membership';

const template = 'membershipNumber,fullName,email,phone\n00123,Example Member,member@example.com,09031234567\n';

export function MembershipImport({ electionId }: { electionId: string }) {
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<Extract<MembershipPreview, { ok: true }> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadFile(file?: File) {
    setMessage(null);
    setPreview(null);
    if (!file) return;
    if (file.size > 500_000) { setMessage('File is too large (maximum 500 KB).'); return; }
    setCsv(await file.text());
  }

  async function check() {
    setBusy(true); setMessage(null);
    const result = await previewMemberships(electionId, csv);
    setBusy(false);
    if (result.ok) setPreview(result); else setMessage(result.error);
  }

  async function commit() {
    setBusy(true); setMessage(null);
    const result = await importMemberships(electionId, csv);
    setBusy(false);
    setMessage(result.message);
    if (result.ok) { setPreview(null); setCsv(''); }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Correct the CSV below and preview again. The import is all-or-nothing: every row must be valid and unique.</p>
      <a className="btn btn-secondary btn-sm inline-flex" download="membership-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}>Download CSV template</a>
      <label className="block">
        <span className="label">Choose a CSV file</span>
        <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => loadFile(e.target.files?.[0])} className="block w-full text-sm" />
      </label>
      <label className="block">
        <span className="label">CSV contents</span>
        <textarea className="input font-mono text-xs" rows={7} maxLength={500_000} value={csv} onChange={(e) => { setCsv(e.target.value); setPreview(null); }} placeholder={template} />
      </label>
      <button type="button" className="btn btn-secondary" disabled={busy || !csv.trim()} onClick={check}>{busy ? 'Checking…' : 'Preview import'}</button>
      {preview && <div className="space-y-3" role="status">
        <p className="text-sm"><strong>{preview.counts.valid}</strong> valid · {preview.counts.duplicate} duplicate · {preview.counts.existing} already registered · {preview.counts.invalid} invalid</p>
        <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[40rem] text-left text-xs">
            <thead className="sticky top-0 bg-slate-100"><tr><th className="p-2">Line</th><th className="p-2">Membership number</th><th className="p-2">Name</th><th className="p-2">Phone</th><th className="p-2">Result</th></tr></thead>
            <tbody>{preview.rows.slice(0, 500).map((r) => <tr key={r.line} className="border-t border-slate-100">
              <td className="p-2">{r.line}</td><td className="p-2">{r.membershipNumber ?? '—'}</td><td className="p-2">{r.fullName ?? '—'}</td><td className="p-2">{r.phone ?? '—'}</td>
              <td className={`p-2 ${r.status === 'valid' ? 'text-emerald-800' : 'text-red-800'}`}>{r.status === 'valid' ? 'Ready' : r.reason}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {preview.rows.length > 500 && <p className="hint">Showing the first 500 rows.</p>}
        <button type="button" className="btn btn-primary" disabled={busy || preview.counts.valid === 0 || preview.counts.valid !== preview.rows.length} onClick={commit}>
          {busy ? 'Importing…' : `Import ${preview.counts.valid} record(s)`}
        </button>
      </div>}
      {message && <p className="text-sm" role="status">{message}</p>}
    </div>
  );
}
