/**
 * Shared image upload validation policy across Grafino EMS.
 * Enforces a strict 100 KB maximum file size and safe raster MIME allowlist
 * (JPEG, PNG, WebP) on all image upload inputs.
 */

export const MAX_IMAGE_UPLOAD_KB = 100;
export const MAX_IMAGE_UPLOAD_BYTES = MAX_IMAGE_UPLOAD_KB * 1024; // 102,400 bytes
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type ImageUploadValidationResult =
  | { valid: true }
  | { valid: false; title: string; message: string };

export function formatFileSizeKb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  const kb = bytes / 1024;
  return kb >= 100 ? `${Math.round(kb)} KB` : `${kb.toFixed(1)} KB`;
}

/**
 * Validates that an uploaded image file is an allowed raster format (JPEG/PNG/WebP)
 * and strictly <= 100 KB (102,400 bytes).
 */
export function validateImageUploadFile(file: {
  type?: string | null;
  size: number;
  name?: string;
}): ImageUploadValidationResult {
  const mime = (file.type || '').trim().toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mime as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
    return {
      valid: false,
      title: 'Unsupported Image Format',
      message: 'Only PNG, JPG, and WebP images are allowed (SVG/HTML files are blocked).',
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      title: 'Empty Image File',
      message: 'The selected image file is empty. Please choose a valid image up to 100 KB.',
    };
  }

  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return {
      valid: false,
      title: 'Image Exceeds 100 KB Limit',
      message: `Selected image is ${formatFileSizeKb(file.size)}. Maximum allowed image upload size is ${MAX_IMAGE_UPLOAD_KB} KB.`,
    };
  }

  return { valid: true };
}

/**
 * Computes the exact decoded binary byte size of a base64 `data:image/...;base64,...` URI.
 */
export function estimateDataUrlBinaryBytes(dataUrl: string): number {
  if (typeof dataUrl !== 'string') return 0;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1).trim();
  if (!base64) return 0;
  let padding = 0;
  if (base64.endsWith('==')) padding = 2;
  else if (base64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}
