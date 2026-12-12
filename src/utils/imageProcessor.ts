import heic2any from 'heic2any';

export const MAX_PHOTO_DIMENSION = 2048;

export interface ProcessedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: string;
  width: number;
  height: number;
  wasHeic: boolean;
  wasResized: boolean;
}

export function isHeicFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();
  return (
    name.endsWith('.heic') ||
    name.endsWith('.heif') ||
    type === 'image/heic' ||
    type === 'image/heif' ||
    type === 'image/heic-sequence' ||
    type === 'image/heif-sequence'
  );
}

export function isSupportedImageFile(file: File): boolean {
  if (isHeicFile(file)) return true;
  if (file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(file.name);
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read photo data.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image. The photo format may be unsupported or corrupted.'));
    img.src = url;
  });
}

function splitDataUrl(dataUrl: string, fallbackMime: string): { mimeType: string; base64: string } {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) {
    return { mimeType: fallbackMime, base64: dataUrl };
  }
  const header = dataUrl.slice(0, commaIdx);
  const match = header.match(/^data:([^;]+);base64/i);
  return {
    mimeType: match?.[1] || fallbackMime,
    base64: dataUrl.slice(commaIdx + 1),
  };
}

/**
 * Converts Samsung/iPhone .heic/.heif photos to standard JPEG using heic2any
 * and automatically downscales oversized high-resolution mobile photos (e.g., 9MP–50MP)
 * to a max dimension of 2048px so they render instantly without memory lag.
 */
export async function processImportedImage(
  file: File,
  options?: {
    onStatus?: (message: string) => void;
    maxDimension?: number;
  }
): Promise<ProcessedImageResult> {
  const maxDim = options?.maxDimension ?? MAX_PHOTO_DIMENSION;
  const heic = isHeicFile(file);
  let sourceBlob: Blob = file;
  let preferredMime = file.type || 'image/jpeg';

  if (heic) {
    options?.onStatus?.('Converting photo...');
    try {
      const converted = await heic2any({
        blob: file,
        toType: 'image/jpeg',
        quality: 0.9,
      });
      sourceBlob = Array.isArray(converted) ? converted[0] : converted;
      preferredMime = 'image/jpeg';
    } catch {
      throw new Error('Could not convert HEIC/HEIF photo. Try re-saving as JPG or PNG.');
    }
  } else if (file.size > 4 * 1024 * 1024) {
    options?.onStatus?.('Optimizing large photo...');
  }

  const objectUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await loadImageFromUrl(objectUrl);
    const naturalW = img.naturalWidth;
    const naturalH = img.naturalHeight;

    if (!naturalW || !naturalH) {
      throw new Error('Could not load image dimensions.');
    }

    const largestSide = Math.max(naturalW, naturalH);
    const needsResize = largestSide > maxDim;

    if (needsResize) {
      options?.onStatus?.(heic ? 'Converting photo...' : 'Optimizing photo size...');
      const scale = maxDim / largestSide;
      const targetW = Math.max(1, Math.round(naturalW * scale));
      const targetH = Math.max(1, Math.round(naturalH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not initialize image canvas.');
      }

      const keepPng =
        !heic &&
        (preferredMime === 'image/png' || file.name.toLowerCase().endsWith('.png'));

      if (!keepPng) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const outMime = keepPng ? 'image/png' : 'image/jpeg';
      const dataUrl = keepPng
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/jpeg', 0.9);
      const { mimeType, base64 } = splitDataUrl(dataUrl, outMime);

      return {
        dataUrl,
        base64,
        mimeType,
        width: targetW,
        height: targetH,
        wasHeic: heic,
        wasResized: true,
      };
    }

    // Within 2048px: read the converted JPEG (or original standard image) directly
    const dataUrl = await readBlobAsDataUrl(sourceBlob);
    const { mimeType, base64 } = splitDataUrl(dataUrl, preferredMime);

    return {
      dataUrl,
      base64,
      mimeType,
      width: naturalW,
      height: naturalH,
      wasHeic: heic,
      wasResized: false,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Rotates an image data URL or URL 90 degrees clockwise on an offscreen canvas
 * and returns the updated data URL with swapped width/height.
 */
export async function rotateImageDataUrl90(
  src: string
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImageFromUrl(src);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  if (!srcW || !srcH) {
    throw new Error('Could not rotate image.');
  }

  const outW = srcH;
  const outH = srcW;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize rotation canvas.');
  }

  const isPng = src.startsWith('data:image/png');
  if (!isPng) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
  }

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(Math.PI / 2);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  ctx.restore();

  const dataUrl = isPng
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', 0.92);

  return { dataUrl, width: outW, height: outH };
}
