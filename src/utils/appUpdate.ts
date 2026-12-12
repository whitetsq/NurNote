import { apiFetch } from './apiClient';

export const isTrial = import.meta.env?.MODE === 'private';
const trialUrl = 'https://raw.githubusercontent.com/whitetsq/NurNote/main/updates/trial.json';

export interface ReleaseCheckInfo {
  ok: boolean;
  latestVersion: string;
  tagName: string;
  releaseNotes: string;
  releaseUrl: string;
  apkDownloadUrl: string;
  publishedAt?: string;
}

const SKIPPED_VERSION_KEY = isTrial ? 'nurnote_skipped_trial_version' : 'nurnote_skipped_apk_version';

// The trial feed is informational only. Never accept a download target from it.
export function parseTrialRelease(input: unknown): ReleaseCheckInfo {
  const data = input as Record<string, unknown> | null;
  if (data?.applicationId !== 'com.nurnote.app.trial' ||
      typeof data.version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(data.version) ||
      typeof data.versionCode !== 'number' || !Number.isSafeInteger(data.versionCode) ||
      data.versionCode <= 0 || typeof data.notes !== 'string' || data.notes.length > 500) {
    throw new Error('试学版更新清单无效');
  }
  return { ok: true, tagName: 'v' + data.version, latestVersion: data.version,
    releaseNotes: data.notes, releaseUrl: '', apkDownloadUrl: '' };
}

export async function checkRelease(signal?: AbortSignal): Promise<ReleaseCheckInfo> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 5000);
  try {
    const options: RequestInit = { signal: controller.signal, cache: 'no-store' };
    const response = isTrial
      ? await fetch(trialUrl, { ...options, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
      : await apiFetch('/api/app/latest-release', options);
    if (!response.ok) throw new Error('更新服务不可用');
    const data = await response.json();
    if (isTrial) return parseTrialRelease(data);
    if (!data?.ok || typeof data.latestVersion !== 'string' || !parseSemver(data.latestVersion) ||
        typeof data.releaseUrl !== 'string' || !data.releaseUrl.startsWith('https://github.com/')) {
      throw new Error('暂无有效的正式版本信息');
    }
    return data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '').split('-')[0].split('+')[0];
}

export function parseSemver(raw: string): [number, number, number] | null {
  const clean = normalizeVersion(raw);
  const match = clean.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
  if (!match) return null;
  return [
    Number(match[1] ?? 0),
    Number(match[2] ?? 0),
    Number(match[3] ?? 0),
  ];
}

/**
 * Returns:
 *  1 if latest > current
 *  0 if latest === current (or unparseable)
 * -1 if latest < current
 */
export function compareVersions(current: string, latest: string): -1 | 0 | 1 {
  const cur = parseSemver(current);
  const lat = parseSemver(latest);
  if (!cur || !lat) return 0;
  for (let i = 0; i < 3; i++) {
    if (lat[i] > cur[i]) return 1;
    if (lat[i] < cur[i]) return -1;
  }
  return 0;
}

export function shouldPromptApkUpdate(params: {
  isNativeApk: boolean;
  currentVersion: string;
  latestVersion: string;
  skippedVersion?: string | null;
  manualCheck?: boolean;
}): boolean {
  if (!params.manualCheck && !params.isNativeApk) {
    return false;
  }
  if (compareVersions(params.currentVersion, params.latestVersion) !== 1) {
    return false;
  }
  if (
    !params.manualCheck &&
    params.skippedVersion &&
    normalizeVersion(params.skippedVersion) === normalizeVersion(params.latestVersion)
  ) {
    return false;
  }
  return true;
}

export function getSkippedApkVersion(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(SKIPPED_VERSION_KEY);
  } catch {
    return null;
  }
}

export function setSkippedApkVersion(version: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SKIPPED_VERSION_KEY, normalizeVersion(version));
  } catch {
    // Non-critical preference
  }
}

export function clearSkippedApkVersion(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SKIPPED_VERSION_KEY);
  } catch {
    // Non-critical preference
  }
}
