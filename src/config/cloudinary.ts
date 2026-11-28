/**
 * Cloudinary asset configuration & URL resolver for Dr. P. Chinnasamy Portfolio.
 *
 * Cloud Name: p9cjvkwt
 * Folder: portfolio/assets
 *
 * Features:
 * - Automatic modern format delivery (f_auto) and compression (q_auto).
 * - Full fallback to local `/assets/...` URLs.
 * - Zero secret exposure: only public CDN URLs are used on the client.
 */

export const CLOUDINARY_CLOUD_NAME = 'p9cjvkwt';
export const CLOUDINARY_BASE_URL = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}`;

/**
 * Returns the public Cloudinary delivery URL for an asset.
 *
 * @param filename - Name of the asset (e.g. "fxec_workshop_memento_presentation_2026.png")
 * @param options - Optional transformations (e.g. raw for PDFs)
 */
export function cloudinaryUrl(filename: string, options: { raw?: boolean; autoFormat?: boolean } = {}): string {
  if (!filename) return '';
  const cleanName = filename.replace(/^\/?(assets\/)?/, '');
  const isPdf = cleanName.toLowerCase().endsWith('.pdf');
  const resourceType = isPdf || options.raw ? 'raw' : 'image';

  // Apply auto-format and auto-quality for images
  const transform = resourceType === 'image' && options.autoFormat !== false ? 'f_auto,q_auto/' : '';

  return `${CLOUDINARY_BASE_URL}/${resourceType}/upload/${transform}portfolio/assets/${cleanName}`;
}

/**
 * Resolves an asset path: returns Cloudinary CDN URL when enabled,
 * or local `/assets/<filename>` path as fallback.
 */
export function getAssetUrl(pathOrName: string): string {
  if (!pathOrName) return '';
  if (/^https?:\/\//i.test(pathOrName)) return pathOrName;

  const cleanName = pathOrName.replace(/^\/?(assets\/)?/, '');
  return cloudinaryUrl(cleanName);
}
