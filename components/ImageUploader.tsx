'use client';

import { upload } from '@vercel/blob/client';
import { useId, useState } from 'react';
import { CircularProgress } from './CircularProgress';
import { compressBrandingImage, compressImage } from '@/lib/image-compress';
import { requestedPathname, validateFileMeta, type UploadKind } from '@/lib/upload-policy';

export type Uploaded = { url: string; path: string } | null;

/**
 * Compresses (images) then uploads straight to Vercel Blob using a short-lived
 * token from /api/upload. Writes the result into hidden inputs (for server-action forms)
 * and/or reports it via onChange (for the JSON nomination form).
 */
export function ImageUploader({
  kind,
  electionId,
  organisationId,
  departmentId,
  label,
  required,
  hint,
  urlName = 'imageUrl',
  pathName = 'imagePath',
  initialUrl,
  initialPath,
  onChange,
  consentToken,
  previewFit = 'cover',
  filenameFieldName,
  clearName,
}: {
  kind: UploadKind;
  electionId?: string;
  organisationId?: string;
  departmentId?: string;
  label: string;
  required?: boolean;
  hint?: string;
  urlName?: string;
  pathName?: string;
  initialUrl?: string | null;
  initialPath?: string | null;
  onChange?: (v: Uploaded) => void;
  /** Public consent uploads may continue after nominations close; the endpoint verifies this token. */
  consentToken?: string;
  previewFit?: 'cover' | 'contain';
  /** Reads the candidate or option name from another field in this form. */
  filenameFieldName?: string;
  clearName?: string;
}) {
  const id = useId();
  const isReceipt = kind === 'nomination-receipt';
  const isBanner = kind === 'branding' && label.toLowerCase().includes('banner');
  const [value, setValue] = useState<Uploaded>(initialUrl && initialPath ? { url: initialUrl, path: initialPath } : null);
  const [cleared, setCleared] = useState(false);
  const [preview, setPreview] = useState<string | null>(initialUrl ?? null);
  const [isPdf, setIsPdf] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (v: Uploaded) => {
    setValue(v);
    setCleared(false);
    onChange?.(v);
  };

  async function onFile(file: File | undefined, form: HTMLFormElement | null) {
    if (!file) return;
    setError(null);
    // Raw phone photos can be several MB; they are compressed below, so only sanity-check type here.
    const typeErr = validateFileMeta(kind, file.type, 0);
    if (typeErr) return setError(typeErr);
    if (kind === 'branding') {
      try {
        const image = await createImageBitmap(file);
        const width = image.width;
        const height = image.height;
        image.close();
        const minWidth = label.toLowerCase().includes('banner') ? 1600 : 120;
        const minHeight = label.toLowerCase().includes('banner') ? 400 : 60;
        if (width < minWidth || height < minHeight) return setError(`Image must be at least ${minWidth} × ${minHeight} pixels.`);
      } catch {
        return setError('Could not read this image. Please choose a JPEG or PNG file.');
      }
    }
    setBusy(true);
    setProgress(null);
    setUploading(false);
    try {
      let body: Blob = file;
      if (file.type.startsWith('image/')) {
        body = kind === 'branding'
          ? await compressBrandingImage(file, label.toLowerCase().includes('banner'))
          : await compressImage(file, isReceipt ? 1600 : 800, isReceipt ? 600 * 1024 : 200 * 1024);
      }
      const sizeErr = validateFileMeta(kind, body.type || file.type, body.size);
      if (sizeErr) throw new Error(sizeErr);
      const contentType = body.type || file.type;
      setUploading(true);
      setProgress(0);
      const field = filenameFieldName ? form?.elements.namedItem(filenameFieldName) : null;
      const name = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value.trim() : '';
      const filename = kind === 'branding'
        ? (isBanner ? 'banner' : 'logo')
        : kind === 'nomination-receipt' ? 'receipt'
        : kind === 'option'
            ? name ? `candidate-${name}` : 'candidate-photo'
            : kind === 'nomination-photo' ? 'candidate-photo'
            : name ? `suggestion-${name}` : 'suggestion';
      const ownerId = departmentId ?? organisationId ?? electionId;
      if (!ownerId) throw new Error('Upload target is missing.');
      const blob = await upload(requestedPathname(kind, ownerId, contentType, filename), body, {
        access: 'public',
        handleUploadUrl: '/api/upload',
        clientPayload: JSON.stringify({ kind, ...(electionId ? { electionId } : {}), ...(organisationId ? { organisationId } : {}), ...(departmentId ? { departmentId } : {}), ...(consentToken ? { consentToken } : {}) }),
        contentType,
        onUploadProgress: ({ loaded, total, percentage }) => {
          const measured = total > 0 ? (loaded / total) * 100 : percentage;
          if (Number.isFinite(measured)) setProgress(Math.min(99, Math.max(0, Math.floor(measured))));
        },
      });
      setProgress(100);
      const pathname = new URL(blob.url).pathname.replace(/^\//, '');
      set({ url: blob.url, path: decodeURIComponent(pathname) });
      setIsPdf(contentType === 'application/pdf');
      setPreview(contentType === 'application/pdf' ? null : URL.createObjectURL(body));
      await new Promise((resolve) => setTimeout(resolve, 350));
    } catch (e) {
      setError(e instanceof Error && e.message.length < 120 ? e.message : 'Upload failed. Please try again.');
    } finally {
      setBusy(false);
      setUploading(false);
    }
  }

  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </label>
      <div className={isBanner ? 'grid gap-3' : 'flex items-center gap-3'}>
        <div className={`${isBanner ? 'relative aspect-[4/1] w-full max-w-xl' : 'relative h-20 w-20 shrink-0'} overflow-hidden rounded-xl border border-slate-300 bg-slate-100`}>
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt={`${label} preview`} className={`h-full w-full ${previewFit === 'contain' ? 'object-contain' : 'object-cover'}`} />
          ) : (
            <span className="flex h-full w-full items-center justify-center px-1 text-center text-xs text-slate-600">
              {isPdf && value ? 'PDF attached' : 'None'}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <input
            id={id}
            type="file"
            accept={kind === 'branding' ? 'image/jpeg,image/png' : isReceipt ? 'image/jpeg,image/png,image/webp,application/pdf' : 'image/jpeg,image/png,image/webp'}
            capture={undefined}
            disabled={busy}
            required={required && !value}
            onChange={(e) => onFile(e.target.files?.[0], e.currentTarget.form)}
            className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-slate-200 file:px-4 file:py-2 file:text-sm file:font-semibold"
          />
          {busy && <div className="mt-3"><CircularProgress percentage={uploading ? progress : null} label={uploading ? `Uploading ${label.toLowerCase()}` : `Preparing ${label.toLowerCase()}`} /></div>}
          {(value || preview) && !busy && (
            <button type="button" className="mt-1 text-xs text-red-800 underline" onClick={() => { set(null); setPreview(null); setIsPdf(false); setCleared(true); }}>
              Remove
            </button>
          )}
        </div>
      </div>
      {hint && <p className="hint">{hint}</p>}
      {error && <p role="alert" className="mt-1 text-sm text-red-800">{error}</p>}
      <input type="hidden" name={urlName} value={value?.url ?? ''} />
      <input type="hidden" name={pathName} value={value?.path ?? ''} />
      {clearName && <input type="hidden" name={clearName} value={cleared ? 'true' : 'false'} />}
    </div>
  );
}
