'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ProgressBar } from './ProgressBar';

export function SpouseEvidenceUpload({ electionId, spouseId }: { electionId: string; spouseId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setProgress(0); setMessage(null); setError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await new Promise<Response>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `/api/admin/elections/${electionId}/membership-evidence`);
        xhr.responseType = 'json';
        xhr.upload.onprogress = (progressEvent) => {
          if (progressEvent.lengthComputable) setProgress(Math.min(95, Math.round(progressEvent.loaded / progressEvent.total * 95)));
        };
        xhr.onload = () => resolve(new Response(JSON.stringify(xhr.response), { status: xhr.status, headers: { 'Content-Type': 'application/json' } }));
        xhr.onerror = () => reject(new Error('Network problem. Please try again.'));
        xhr.send(form);
      });
      const result = await response.json() as { ok?: boolean; message?: string; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? 'Could not upload evidence.');
      setProgress(100); setMessage(result.message ?? 'Evidence uploaded.');
      formElement.reset();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not upload evidence.');
      setProgress(null);
    } finally { setBusy(false); }
  }

  return <form onSubmit={upload} className="space-y-2">
    <input type="hidden" name="recordId" value={spouseId}/>
    <input className="input" type="file" name="evidence" accept="image/jpeg,image/png,image/webp,application/pdf" required disabled={busy}/>
    <p className="hint">Private, encrypted evidence. PDF or image up to 2 MB.</p>
    <button className="btn btn-secondary" type="submit" disabled={busy}>{busy ? 'Uploading…' : 'Upload marriage evidence'}</button>
    {progress !== null && <ProgressBar percentage={progress} label="Uploading marriage evidence"/>}
    {message && <p className="text-sm text-emerald-800" role="status">{message}</p>}
    {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
  </form>;
}
