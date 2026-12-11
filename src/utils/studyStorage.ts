import { CORRUPT_BACKUP_KEY, STORAGE_KEY, type StorageLike } from './studyMigration';

/**
 * Maximum raw JSON size accepted for a single external knowledge package import (16 MiB UTF-8).
 * Supports multi-thousand card knowledge packs persisted in IndexedDB while protecting memory.
 */
export const MAX_EXTERNAL_IMPORT_BYTES = 16 * 1024 * 1024;

/**
 * LocalStorage soft warning threshold (~3.0 MiB in UTF-16 bytes) and hard pre-flight cap (~4.5 MiB).
 * Most mobile/desktop browsers enforce a ~5 MiB per-origin LocalStorage ceiling.
 */
export const LOCAL_STORAGE_SOFT_LIMIT_BYTES = 3 * 1024 * 1024;
export const LOCAL_STORAGE_HARD_LIMIT_BYTES = Math.floor(4.5 * 1024 * 1024);

export type StorageBackendKind = 'localStorage' | 'indexeddb' | 'memory';
export type StorageCapacityLevel = 'ok' | 'warning' | 'critical';

export interface StorageUsageSnapshot {
  backend: StorageBackendKind;
  usedBytes: number;
  softLimitBytes: number;
  hardLimitBytes: number;
  usagePercent: number;
  level: StorageCapacityLevel;
  warningMessage?: string;
}

export type StorageWriteResult =
  | { ok: true; usage: StorageUsageSnapshot }
  | {
      ok: false;
      code: 'STORAGE_QUOTA_EXCEEDED' | 'STORAGE_WRITE_ERROR';
      error: string;
      usage: StorageUsageSnapshot;
    };

/**
 * Unified data access adapter for NurNote's persisted study state.
 * Currently backed by LocalStorage (synchronous), while exposing optional async hooks
 * (`loadRawAsync` / `saveRawAsync`) so a future IndexedDB migration can swap the adapter
 * without changing store business logic.
 */
export interface StudyStorageAdapter {
  readonly backend: StorageBackendKind;
  readonly softLimitBytes: number;
  readonly hardLimitBytes: number;
  loadRaw(): string | null;
  saveRaw(raw: string): StorageWriteResult;
  canFitRaw(raw: string): { allowed: boolean; usage: StorageUsageSnapshot };
  saveCorruptBackup(raw: string): void;
  clearCorruptBackup(): void;
  measureUsage(rawOverride?: string): StorageUsageSnapshot;
  loadRawAsync?(): Promise<string | null>;
  saveRawAsync?(raw: string): Promise<StorageWriteResult>;
}

/**
 * Estimate byte footprint in browser LocalStorage (UTF-16 code units = 2 bytes per JS char).
 */
export function estimateStorageBytes(text: string): number {
  return text.length * 2;
}

export function estimateUtf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function formatStorageBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function buildStorageUsageSnapshot(
  backend: StorageBackendKind,
  usedBytes: number,
  softLimitBytes: number,
  hardLimitBytes: number
): StorageUsageSnapshot {
  const safeHard = Math.max(1, hardLimitBytes);
  const usagePercent = Math.min(100, Math.round((usedBytes / safeHard) * 100));
  const level: StorageCapacityLevel =
    usedBytes >= hardLimitBytes
      ? 'critical'
      : usedBytes >= softLimitBytes
        ? 'warning'
        : 'ok';

  const engineLabel = backend === 'indexeddb' ? 'IndexedDB' : 'LocalStorage';
  const warningMessage =
    level === 'critical'
      ? `本地存储（${engineLabel}）已达安全上限，无法继续写入大规模知识包，请先在「设置」导出 JSON 备份或清理数据。`
      : level === 'warning'
        ? `本地存储（${engineLabel}）容量已接近预警阈值，建议在「设置」中先导出 JSON 备份以防写入受限。`
        : undefined;

  return {
    backend,
    usedBytes,
    softLimitBytes,
    hardLimitBytes,
    usagePercent,
    level,
    warningMessage,
  };
}

export interface StorageAdapterOptions {
  storageKey?: string;
  corruptBackupKey?: string;
  softLimitBytes?: number;
  hardLimitBytes?: number;
  backend?: StorageBackendKind;
}

export function createStorageAdapter(
  storage: StorageLike | null,
  options: StorageAdapterOptions = {}
): StudyStorageAdapter {
  const storageKey = options.storageKey ?? STORAGE_KEY;
  const corruptKey = options.corruptBackupKey ?? CORRUPT_BACKUP_KEY;
  const softLimitBytes = options.softLimitBytes ?? LOCAL_STORAGE_SOFT_LIMIT_BYTES;
  const hardLimitBytes = options.hardLimitBytes ?? LOCAL_STORAGE_HARD_LIMIT_BYTES;
  const backend: StorageBackendKind = options.backend ?? 'localStorage';

  const measureUsage = (rawOverride?: string): StorageUsageSnapshot => {
    let raw = rawOverride;
    if (raw === undefined && storage) {
      try {
        raw = storage.getItem(storageKey) ?? '';
      } catch {
        raw = '';
      }
    }
    const usedBytes = estimateStorageBytes(raw ?? '');
    return buildStorageUsageSnapshot(backend, usedBytes, softLimitBytes, hardLimitBytes);
  };

  const canFitRaw = (raw: string) => {
    const usage = measureUsage(raw);
    return {
      allowed: usage.usedBytes <= hardLimitBytes,
      usage,
    };
  };

  const loadRaw = (): string | null => {
    if (!storage) return null;
    try {
      return storage.getItem(storageKey);
    } catch {
      return null;
    }
  };

  const saveRaw = (raw: string): StorageWriteResult => {
    const check = canFitRaw(raw);
    if (!check.allowed) {
      return {
        ok: false,
        code: 'STORAGE_QUOTA_EXCEEDED',
        error: `本地存储容量超限（预计占用 ${formatStorageBytes(
          check.usage.usedBytes
        )}，安全上限 ${formatStorageBytes(
          hardLimitBytes
        )}），已中止写入以保护现有学习记录。请先导出备份或减少外部知识包体积。`,
        usage: check.usage,
      };
    }

    if (!storage) {
      return { ok: true, usage: check.usage };
    }

    try {
      storage.setItem(storageKey, raw);
      return { ok: true, usage: check.usage };
    } catch (err) {
      const detail = err instanceof Error ? err.message : '存储空间不足或浏览器限制';
      const isQuota =
        (err instanceof Error &&
          (err.name === 'QuotaExceededError' || /quota|storage|exceed/i.test(err.message))) ||
        check.usage.usedBytes >= softLimitBytes;
      return {
        ok: false,
        code: isQuota ? 'STORAGE_QUOTA_EXCEEDED' : 'STORAGE_WRITE_ERROR',
        error: isQuota
          ? `浏览器本地存储空间不足（${detail.slice(0, 60)}），写入已取消，原有学习数据保持不变。请先在「设置」导出 JSON 备份。`
          : `本地保存失败（${detail.slice(0, 60)}）。请立即在「设置」导出 JSON 备份，避免学习记录丢失。`,
        usage: check.usage,
      };
    }
  };

  const saveCorruptBackup = (raw: string) => {
    if (!storage) return;
    try {
      storage.setItem(corruptKey, raw);
    } catch {
      // Ignore secondary storage errors when quota is already full
    }
  };

  const clearCorruptBackup = () => {
    if (!storage) return;
    try {
      storage.removeItem(corruptKey);
    } catch {
      // Ignore
    }
  };

  return {
    backend,
    softLimitBytes,
    hardLimitBytes,
    loadRaw,
    saveRaw,
    canFitRaw,
    saveCorruptBackup,
    clearCorruptBackup,
    measureUsage,
    loadRawAsync: async () => loadRaw(),
    saveRawAsync: async (raw: string) => saveRaw(raw),
  };
}

export function createBrowserLocalStorageAdapter(): StudyStorageAdapter {
  const storage = typeof window !== 'undefined' ? window.localStorage : null;
  return createStorageAdapter(storage, { backend: 'localStorage' });
}

export function createMemoryStorageAdapter(
  initial: Record<string, string> = {},
  options: StorageAdapterOptions = {}
): StudyStorageAdapter & { dump: () => Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  const backing: StorageLike = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
  const adapter = createStorageAdapter(backing, {
    ...options,
    backend: options.backend ?? 'memory',
  });
  return {
    ...adapter,
    dump: () => Object.fromEntries(map.entries()),
  };
}
