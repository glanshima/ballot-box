'use client';

export function postFormWithProgress<T>(url: string, form: FormData, onProgress: (percentage: number) => void) {
  return new Promise<{ status: number; ok: boolean; data: T }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = () => reject(new Error('Network problem while uploading.'));
    xhr.onabort = () => reject(new Error('Upload was cancelled.'));
    xhr.onload = () => {
      let data: T;
      try { data = JSON.parse(xhr.responseText) as T; }
      catch { reject(new Error('The server returned an invalid response.')); return; }
      resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300, data });
    };
    xhr.send(form);
  });
}
