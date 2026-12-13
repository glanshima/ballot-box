'use client';

import { useState } from 'react';
import { previewVoters, type PreviewResult } from '@/lib/actions/voters';
import { postCsvWithProgress, type CsvUploadProgress } from '@/lib/csv-upload-progress';
import { ProgressBar } from './ProgressBar';
import { COUNTRY_CALLING_CODES } from './CountryPhoneInput';
import { ErrorMessage } from './ErrorMessage';

export function VoterImport({ electionId, defaultCountryCode = '234' }: { electionId: string; defaultCountryCode?: string }) {
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<Extract<PreviewResult, { ok: true }> | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; errorCode?: string; referenceId?: string; importedCount?: number; totalCount?: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<CsvUploadProgress | null>(null);
  const [countryCode, setCountryCode] = useState(defaultCountryCode || '234');

  async function previewCsv(text: string, code = countryCode) {
    setMsg(null);
    setPreview(null);
    if (!text.trim()) return;
    setBusy(true);
    const res = await previewVoters(electionId, text, code);
    setBusy(false);
    if (res.ok) setPreview(res);
    else setMsg({ ok: false, text: res.error });
  }

  async function onFile(file: File | undefined) {
    setMsg(null);
    setPreview(null);
    if (!file) return;
    if (file.size > 500_000) { setMsg({ ok: false, text: 'File is too large (maximum 500 KB).' }); return; }
    const text = await file.text();
    setCsv(text);
    await previewCsv(text);
  }

  async function doImport() {
    setBusy(true);
    setMsg(null);
    setProgress({ percentage: 0, stage: 'sending' });
    try {
      const res = await postCsvWithProgress<{ ok: boolean; message: string; errorCode?: string; referenceId?: string; importedCount?: number; totalCount?: number }>(`/api/admin/elections/${electionId}/voter-import`, csv, setProgress, { countryCode });
      setMsg({ ok: res.ok, text: res.message, errorCode: res.errorCode, referenceId: res.referenceId, importedCount: res.importedCount, totalCount: res.totalCount });
      if (res.ok) { setPreview(null); setCsv(''); }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? `${e.message} The server may have saved some rows. Refresh the voter list, then preview this CSV again; records already imported are skipped.` : 'We could not confirm the import result. Refresh the voter list, then preview this CSV again; records already imported are skipped.' });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div>
      <label htmlFor="voter-csv-country" className="label">Country code for unprefixed phone numbers</label>
      <select id="voter-csv-country" className="input mb-3" value={countryCode} disabled={busy} onChange={(e) => {
        const code = e.target.value;
        setCountryCode(code);
        if (csv.trim()) void previewCsv(csv, code);
      }}>
        {COUNTRY_CALLING_CODES.map(([name, iso, code]) => <option key={`${iso}-${code}`} value={code}>{name} (+{code})</option>)}
      </select>
      <p className="hint mb-3">Unprefixed numbers and Excel values ending in .00 are normalized with this code. Numbers beginning with + or 00 keep their international code.</p>
      <label htmlFor="voter-csv" className="label">Upload CSV (columns: email, optional phone, optional name)</label>
      <input id="voter-csv" type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])}
        className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-slate-200 file:px-4 file:py-2 file:text-sm file:font-semibold" />
      {preview && (
        <div className="mt-4">
          <p className="text-sm" role="status">
            <strong>{preview.counts.valid}</strong> will be imported · {preview.counts.existing} already listed · {preview.counts.duplicate} duplicates in file · {preview.counts.invalid} invalid
          </p>
          <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-100">
                <tr><th className="px-3 py-2">Line</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Phone</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Result</th></tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 300).map((r) => (
                  <tr key={r.line} className="border-t border-slate-100">
                    <td className="px-3 py-1.5">{r.line}</td>
                    <td className="px-3 py-1.5 break-all">{r.email ?? '—'}</td>
                    <td className="px-3 py-1.5">{r.phone ?? '—'}</td>
                    <td className="px-3 py-1.5">{r.name}</td>
                    <td className={`px-3 py-1.5 ${r.status === 'valid' ? 'text-green-800' : 'text-red-800'}`}>{r.status === 'valid' ? 'OK' : r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.rows.length > 300 && <p className="hint">Showing the first 300 rows; all valid rows will be imported.</p>}
          <button type="button" className="btn btn-primary mt-3" disabled={busy || preview.counts.valid === 0} onClick={doImport}>
            {busy ? 'Importing…' : `Import ${preview.counts.valid} voter(s)`}
          </button>
          {busy && progress && <div className="mt-3"><ProgressBar percentage={progress.percentage} label={progress.stage === 'sending' ? 'Uploading voter CSV' : 'Saving voter records'} /></div>}
        </div>
      )}
      {msg?.ok && <p role="status" className="mt-3 rounded-md bg-green-50 px-3 py-2 text-sm text-green-900">{msg.text}</p>}
      {msg && !msg.ok && <div className="mt-3"><ErrorMessage severity={msg.errorCode === 'FILE_IMPORT_PARTIAL' ? 'warning' : 'error'} title={msg.errorCode === 'FILE_IMPORT_PARTIAL' ? 'Import stopped before all rows were saved' : 'Import not completed'} message={msg.text} nextStep={msg.errorCode === 'FILE_IMPORT_PARTIAL' ? 'Refresh the voter list to confirm saved rows, then preview the same CSV again to import any missing rows.' : undefined} referenceId={msg.referenceId} operationMayHaveChanged={msg.errorCode === 'FILE_IMPORT_PARTIAL'} /></div>}
    </div>
  );
}
