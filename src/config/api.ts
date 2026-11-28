const rawBaseUrl = (import.meta.env.VITE_API_URL || '').trim();

/**
 * Base URL for the backend API (Render Web Service in production).
 * When unset in local development, relative `/api/...` paths fall back to Vite's dev proxy.
 */
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '').replace(/\/api$/i, '');

/**
 * Builds a full API endpoint URL using VITE_API_URL when configured.
 */
export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}
