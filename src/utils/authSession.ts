/**
 * In-memory Bearer token holder for protected /api/ai/* requests.
 * Kept strictly in JS/React memory (never persisted to localStorage or sessionStorage).
 */
let currentAccessToken: string | null = null;
let currentUserSub: string | null = null;

export function getAccessToken(): string | null {
  return currentAccessToken;
}

export function getAuthenticatedUser(): string | null {
  return currentUserSub;
}

export function setAccessSession(token: string | null, userSub: string | null): void {
  currentAccessToken = token;
  currentUserSub = userSub;
}

export function clearAccessSession(): void {
  currentAccessToken = null;
  currentUserSub = null;
}

export function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (currentAccessToken) {
    headers.Authorization = `Bearer ${currentAccessToken}`;
  }
  return headers;
}
