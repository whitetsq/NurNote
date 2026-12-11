import { getAuthHeaders } from './authSession';

/**
 * Resolves an API path against an optional remote backend base URL.
 * - On Web / PWA (same-origin Express server): baseUrl is empty -> returns '/api/...'
 * - Inside Capacitor Android APK: VITE_API_BASE_URL is injected at build time -> returns 'https://example.com/api/...'
 */
export function resolveApiUrl(path: string, baseUrl?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const trimmedBase = (baseUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmedBase) {
    return normalizedPath;
  }
  return `${trimmedBase}${normalizedPath}`;
}

export function apiUrl(path: string): string {
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;
  return resolveApiUrl(path, envBase);
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const baseHeaders: Record<string, string> = {};
  if (init.headers) {
    const incoming = new Headers(init.headers);
    incoming.forEach((value, key) => {
      baseHeaders[key] = value;
    });
  }
  const mergedHeaders = getAuthHeaders(baseHeaders);
  return fetch(apiUrl(path), {
    ...init,
    headers: mergedHeaders,
  });
}
