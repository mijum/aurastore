/*
 * Product cut-outs are made in the admin's browser, never on the server (the VPS has 512 MB):
 * optional AI background removal, then trimming of transparent margins, then WebP compression.
 * The result is uploaded through the normal /api/admin/uploads endpoint, which checks the file signature.
 */

/** Longest side of a saved cut-out. The showcase never draws one larger than ~700 px. */
const MAX_SIDE = 1600;
/** Pixels this transparent or less count as empty margin. */
const ALPHA_THRESHOLD = 8;
const PADDING = 2;

export interface PreparedImage {
  blob: Blob;
  width: number;
  height: number;
}

/**
 * Removes the background with @imgly/background-removal. The library (and its AI model, fetched from
 * img.ly's CDN on first use and then cached by the browser) only loads when this is called.
 */
export async function removeBackgroundInBrowser(file: Blob, onProgress?: (label: string, fraction: number) => void): Promise<Blob> {
  const { removeBackground } = await import('@imgly/background-removal');
  return removeBackground(file, {
    model: 'isnet_fp16',
    output: { format: 'image/png' },
    progress: (key, current, total) => onProgress?.(key.startsWith('fetch') ? 'Downloading the cut-out model' : 'Removing the background', total ? current / total : 0),
  });
}

/** The box around every pixel that is not (nearly) transparent, or null for an empty image. */
export function opaqueBounds(data: Uint8ClampedArray, width: number, height: number): { x: number; y: number; w: number; h: number } | null {
  let top = height, left = width, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > ALPHA_THRESHOLD) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) return null;
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** Trims transparent margins, scales down to MAX_SIDE and encodes as WebP. */
export async function trimAndCompress(source: Blob, quality = 0.9): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(source);
  const full = document.createElement('canvas');
  full.width = bitmap.width;
  full.height = bitmap.height;
  const fullCtx = full.getContext('2d', { willReadFrequently: true })!;
  fullCtx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const bounds = opaqueBounds(fullCtx.getImageData(0, 0, full.width, full.height).data, full.width, full.height);
  if (!bounds) throw new Error('The image is completely transparent');
  const crop = {
    x: Math.max(0, bounds.x - PADDING),
    y: Math.max(0, bounds.y - PADDING),
    w: Math.min(full.width, bounds.x + bounds.w + PADDING) - Math.max(0, bounds.x - PADDING),
    h: Math.min(full.height, bounds.y + bounds.h + PADDING) - Math.max(0, bounds.y - PADDING),
  };

  const scale = Math.min(1, MAX_SIDE / Math.max(crop.w, crop.h));
  const out = document.createElement('canvas');
  out.width = Math.round(crop.w * scale);
  out.height = Math.round(crop.h * scale);
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, crop.x, crop.y, crop.w, crop.h, 0, 0, out.width, out.height);

  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/webp', quality));
  if (!blob || blob.type !== 'image/webp') throw new Error('This browser cannot save WebP images; try Chrome, Edge or Firefox');
  return { blob, width: out.width, height: out.height };
}
