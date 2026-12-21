// ============================================================
// Machine Day photo pipeline (browser only)
// ============================================================
// A picked photo is decoded, cropped to a bounded size, rotated by canvas and
// re-encoded as JPEG. Canvas output carries no EXIF metadata, so GPS
// location and camera details from the original file never reach IndexedDB.

export const MAX_PHOTO_DIMENSION = 720;
export const MAX_PHOTO_BYTES = 350 * 1024;

export type PhotoRotation = 0 | 90 | 180 | 270;

export class MachinePhotoError extends Error {
  constructor(
    public readonly code: 'decode' | 'too-large',
    message: string,
  ) {
    super(message);
    this.name = 'MachinePhotoError';
  }
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function decodeImage(blob: Blob): Promise<DecodedImage> {
  if (blob.size === 0 || (blob.type && !blob.type.startsWith('image/'))) {
    throw new MachinePhotoError('decode', 'Not an image.');
  }
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Some browsers cannot decode every format with createImageBitmap;
      // fall through to the <img> decoder.
    }
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new MachinePhotoError('decode', 'Could not decode image.');
  }
  return new Promise<DecodedImage>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) {
        URL.revokeObjectURL(url);
        reject(new MachinePhotoError('decode', 'Could not decode image.'));
        return;
      }
      resolve({
        source: image,
        width: image.naturalWidth,
        height: image.naturalHeight,
        close: () => URL.revokeObjectURL(url),
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new MachinePhotoError('decode', 'Could not decode image.'));
    };
    image.src = url;
  });
}

function encodeJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new MachinePhotoError('decode', 'Could not encode image.'));
        else resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

// Re-encodes any browser-decodable image as a bounded JPEG blob, optionally
// rotated a quarter turn clockwise. No location or EXIF metadata survives the
// canvas pass.
export async function resizePhotoBlob(blob: Blob, rotation: PhotoRotation = 0): Promise<Blob> {
  const image = await decodeImage(blob);
  try {
    const swap = rotation === 90 || rotation === 270;
    const outWidth = swap ? image.height : image.width;
    const outHeight = swap ? image.width : image.height;
    const scale = Math.min(1, MAX_PHOTO_DIMENSION / Math.max(outWidth, outHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(outWidth * scale));
    canvas.height = Math.max(1, Math.round(outHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new MachinePhotoError('decode', 'Canvas unavailable.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.save();
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((rotation * Math.PI) / 180);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    context.drawImage(image.source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    context.restore();
    let encoded = await encodeJpeg(canvas, 0.72);
    if (encoded.size > MAX_PHOTO_BYTES) encoded = await encodeJpeg(canvas, 0.5);
    if (encoded.size > MAX_PHOTO_BYTES) {
      throw new MachinePhotoError('too-large', 'Photo too large.');
    }
    return encoded;
  } finally {
    image.close();
  }
}

// A camera photo can be HEIC on iOS, which browsers may not decode; the
// caller reports a clear read error and keeps the previous photo in that case.
export async function rotatePhotoBlob(blob: Blob): Promise<Blob> {
  return resizePhotoBlob(blob, 90);
}

export function photoKey(
  userId: string,
  station: string,
  variant: string,
  machineNumber: string,
): string {
  return `${userId}|${station}|${variant}|${machineNumber}`;
}
