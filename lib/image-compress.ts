// Browser-only helper: downscale + re-encode an image before upload.
// Keeps ballots fast on phones and free-tier Blob storage small.

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/jpeg', quality),
  );
}

export async function compressImage(file: File, maxWidth = 800, targetBytes = 200 * 1024): Promise<Blob> {
  const bitmap = await createImageBitmap(file); // honours EXIF orientation
  const scale = Math.min(1, maxWidth / bitmap.width);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');
  ctx.fillStyle = '#fff'; // flatten transparency
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  let quality = 0.85;
  let blob = await toBlob(canvas, quality);
  while (blob.size > targetBytes && quality > 0.4) {
    quality -= 0.1;
    blob = await toBlob(canvas, quality);
  }
  return blob;
}

/** Branding images retain PNG transparency and enough pixels for print headers. */
export async function compressBrandingImage(file: File, banner = false): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  if (banner) {
    const scale = Math.min(1, 2000 / bitmap.width, 1000 / bitmap.height);
    const width = Math.max(1600, Math.round(bitmap.width * scale));
    const height = Math.round(width / 4);
    const cropScale = Math.max(width / bitmap.width, height / bitmap.height);
    const sourceWidth = width / cropScale;
    const sourceHeight = height / cropScale;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not prepare the image.');
    if (file.type !== 'image/png') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, (bitmap.width - sourceWidth) / 2, (bitmap.height - sourceHeight) / 2, sourceWidth, sourceHeight, 0, 0, width, height);
    bitmap.close();
    return encodeBrandingCanvas(canvas, file.type);
  }
  const scale = Math.min(1, 2000 / bitmap.width, 1000 / bitmap.height);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare the image.');
  if (file.type !== 'image/png') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return encodeBrandingCanvas(canvas, file.type);
}

function encodeBrandingCanvas(canvas: HTMLCanvasElement, sourceType: string): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (!blob) reject(new Error('Could not encode image.'));
    else if (blob.size > 2 * 1024 * 1024) reject(new Error('Image is too large after processing (maximum 2 MB).'));
    else resolve(blob);
  }, sourceType === 'image/png' ? 'image/png' : 'image/jpeg', 0.9));
}
