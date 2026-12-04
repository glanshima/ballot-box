'use client';

export type CsvUploadProgress = { percentage: number; stage: 'sending' | 'processing' };

/** Tracks the real CSV request upload, then holds at the processing stage until the server responds. */
export function postCsvWithProgress<T extends { ok: boolean; message: string }>(
  url: string,
  csv: string,
  onProgress: (progress: CsvUploadProgress) => void,
  extra: Record<string, string> = {},
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let processingTimer: ReturnType<typeof setInterval> | undefined;
    let processingPercent = 90;
    const stopProcessingTimer = () => {
      if (processingTimer) clearInterval(processingTimer);
      processingTimer = undefined;
    };
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress({ percentage: Math.min(85, Math.round((event.loaded / event.total) * 85)), stage: 'sending' });
    };
    xhr.upload.onload = () => {
      onProgress({ percentage: processingPercent, stage: 'processing' });
      // Backend work has no row-level progress events; advance gradually to 99,
      // then use the response as the authoritative completion signal.
      processingTimer = setInterval(() => {
        processingPercent = Math.min(99, processingPercent + 1);
        onProgress({ percentage: processingPercent, stage: 'processing' });
      }, 900);
    };
    xhr.onerror = () => { stopProcessingTimer(); reject(new Error('Network problem while uploading the CSV.')); };
    xhr.onabort = () => { stopProcessingTimer(); reject(new Error('CSV upload was cancelled.')); };
    xhr.onload = () => {
      stopProcessingTimer();
      let result: T | null = null;
      try { result = JSON.parse(xhr.responseText) as T; } catch { /* handled below */ }
      if (xhr.status < 200 || xhr.status >= 300 || !result) {
        reject(new Error(result?.message ?? 'The server could not process this CSV.'));
        return;
      }
      const completedResult = result;
      if (completedResult.ok) {
        onProgress({ percentage: 100, stage: 'processing' });
        // Keep 100% visible long enough to register before the caller clears it.
        setTimeout(() => resolve(completedResult), 650);
      } else resolve(completedResult);
    };
    xhr.send(JSON.stringify({ csv, ...extra }));
  });
}
