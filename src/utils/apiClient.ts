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
