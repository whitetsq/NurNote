import { CORRUPT_BACKUP_KEY, STORAGE_KEY, type StorageLike } from './studyMigration';
import {
  buildStorageUsageSnapshot,
  createStorageAdapter,
  estimateStorageBytes,
  formatStorageBytes,
  LOCAL_STORAGE_SOFT_LIMIT_BYTES,
  type StorageBackendKind,
  type StorageUsageSnapshot,
  type StorageWriteResult,
  type StudyStorageAdapter,
} from './studyStorage';

export const INDEXEDDB_NAME = 'nurnote_study_db_v1';
export const INDEXEDDB_VERSION = 1;
export const INDEXEDDB_STORE_NAME = 'study_kv';
export const INDEXEDDB_STATE_KEY = 'study_state_main';
export const INDEXEDDB_META_KEY = 'study_state_meta';
export const INDEXEDDB_CORRUPT_KEY = 'study_state_corrupt_backup';

/**
 * Large-scale IndexedDB storage budgets (UTF-16 bytes).
 * Supports multi-thousand card knowledge packs (e.g., 3,000+ cards ≈ 12 MiB) comfortably
 * while keeping clear warning & hard-cap protection.
 */
export const INDEXEDDB_SOFT_LIMIT_BYTES = 32 * 1024 * 1024;
export const INDEXEDDB_HARD_LIMIT_BYTES = 64 * 1024 * 1024;

export interface IndexedDbKvEntry {
  key: string;
  value: string;
}

/**
 * Minimal transactional key-value driver over IndexedDB (or an in-memory mock for Node tests).
 * `putTransaction` MUST be atomic: either all entries commit together or none commit on error/abort.
 */
export interface IndexedDbKvDriver {
  get(key: string): Promise<string | null>;
  putTransaction(entries: IndexedDbKvEntry[]): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface HydrateStorageResult {
  raw: string | null;
  source: 'indexeddb' | 'migrated-localStorage' | 'localStorage-fallback' | 'empty';
  migratedFromLocalStorage: boolean;
  usage: StorageUsageSnapshot;
}

export interface HybridStudyStorageAdapter extends StudyStorageAdapter {
  readonly isAsyncHydrationRequired: boolean;
  hydrateAsync(): Promise<HydrateStorageResult>;
  saveRawAsync(raw: string): Promise<StorageWriteResult>;
  loadRawAsync(): Promise<string | null>;
  saveCorruptBackupAsync(raw: string): Promise<void>;
  clearCorruptBackupAsync(): Promise<void>;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err && typeof err.name === 'string' ? err.name : '';
  const message = 'message' in err && typeof err.message === 'string' ? err.message : '';
  return name === 'QuotaExceededError' || /quota|storage|disk|space|exceed/i.test(message);
}

/**
 * Real browser IndexedDB driver using a single `readwrite` object-store transaction
 * for atomic commits and automatic IndexedDB rollback on error/abort.
 */
export function createBrowserIndexedDbDriver(
  dbName: string = INDEXEDDB_NAME,
  storeName: string = INDEXEDDB_STORE_NAME
): IndexedDbKvDriver {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const openDb = (): Promise<IDBDatabase> => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        reject(new Error('IndexedDB is unavailable in this environment'));
        return;
      }
      let req: IDBOpenDBRequest;
      try {
        req = window.indexedDB.open(dbName, INDEXEDDB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName);
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error('Failed to open IndexedDB database'));
      };

      req.onblocked = () => {
        dbPromise = null;
        reject(new Error('IndexedDB open blocked by another tab'));
      };
    });
    return dbPromise;
  };

  return {
    async get(key: string): Promise<string | null> {
      const db = await openDb();
      return new Promise<string | null>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);
        req.onsuccess = () => {
          const val = req.result;
          resolve(typeof val === 'string' ? val : null);
        };
        req.onerror = () => reject(req.error ?? new Error(`IndexedDB get(${key}) failed`));
        tx.onabort = () => reject(tx.error ?? new Error(`IndexedDB get(${key}) aborted`));
      });
    },

    async putTransaction(entries: IndexedDbKvEntry[]): Promise<void> {
      const db = await openDb();
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));

        try {
          for (const entry of entries) {
            store.put(entry.value, entry.key);
          }
        } catch (err) {
          try {
            tx.abort();
          } catch {
            // ignore abort error
          }
          reject(err);
        }
      });
    },

    async delete(key: string): Promise<void> {
      const db = await openDb();
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error(`IndexedDB delete(${key}) failed`));
        tx.onabort = () => reject(tx.error ?? new Error(`IndexedDB delete(${key}) aborted`));
        store.delete(key);
      });
    },
  };
}

/**
 * Deterministic in-memory transactional IndexedDB driver for unit testing
 * (supports simulating write/quota failures and verifying zero partial commits).
 */
export function createMemoryIndexedDbDriver(
  initial: Record<string, string> = {},
  options: {
    onBeforePut?: (entries: IndexedDbKvEntry[]) => void;
    failOnGet?: boolean;
  } = {}
): IndexedDbKvDriver & { dump: () => Record<string, string>; setBeforePut: (fn?: (entries: IndexedDbKvEntry[]) => void) => void } {
  const committed = new Map<string, string>(Object.entries(initial));
  let beforePut = options.onBeforePut;

  return {
    async get(key: string): Promise<string | null> {
      if (options.failOnGet) {
        throw new Error('Simulated IndexedDB unavailable');
      }
      return committed.get(key) ?? null;
    },

    async putTransaction(entries: IndexedDbKvEntry[]): Promise<void> {
      // Stage into a copy first so any error leaves `committed` 100% untouched (atomic rollback)
      const staged = new Map(committed);
      if (beforePut) {
        beforePut(entries);
      }
      for (const entry of entries) {
        staged.set(entry.key, entry.value);
      }
      committed.clear();
      for (const [k, v] of staged.entries()) {
        committed.set(k, v);
      }
    },

    async delete(key: string): Promise<void> {
      committed.delete(key);
    },

    dump: () => Object.fromEntries(committed.entries()),
    setBeforePut: (fn) => {
      beforePut = fn;
    },
  };
}

export interface HybridStorageOptions {
  driver: IndexedDbKvDriver | null;
  fallbackStorage: StorageLike | null;
  softLimitBytes?: number;
  hardLimitBytes?: number;
  storageKey?: string;
  corruptBackupKey?: string;
}

/**
 * Progressive IndexedDB-primary storage adapter with:
 * - Atomic single-transaction writes + rollback on error/quota failure
 * - Automatic one-time migration from legacy LocalStorage (`hushi_banxue_state_v1`) into IndexedDB
 * - Graceful LocalStorage fallback when IndexedDB is unavailable or blocked
 * - Serialized write queue preventing out-of-order commits
 * - Full backward compatibility with the existing `StudyStorageAdapter` interface
 */
export function createHybridStudyStorageAdapter(
  options: HybridStorageOptions
): HybridStudyStorageAdapter {
  const storageKey = options.storageKey ?? STORAGE_KEY;
  const corruptKey = options.corruptBackupKey ?? CORRUPT_BACKUP_KEY;
  const fallbackAdapter = createStorageAdapter(options.fallbackStorage, {
    storageKey,
    corruptBackupKey: corruptKey,
    backend: options.fallbackStorage ? 'localStorage' : 'memory',
  });

  const idbSoftLimit = options.softLimitBytes ?? INDEXEDDB_SOFT_LIMIT_BYTES;
  const idbHardLimit = options.hardLimitBytes ?? INDEXEDDB_HARD_LIMIT_BYTES;

  let activeDriver: IndexedDbKvDriver | null = options.driver;
  let lastCommittedBytes = fallbackAdapter.measureUsage().usedBytes;
  let writeChain: Promise<unknown> = Promise.resolve();

  const currentBackend = (): StorageBackendKind =>
    activeDriver ? 'indexeddb' : fallbackAdapter.backend;

  const currentSoftLimit = (): number =>
    activeDriver ? idbSoftLimit : fallbackAdapter.softLimitBytes;

  const currentHardLimit = (): number =>
    activeDriver ? idbHardLimit : fallbackAdapter.hardLimitBytes;

  const measureUsage = (rawOverride?: string): StorageUsageSnapshot => {
    const usedBytes =
      rawOverride !== undefined ? estimateStorageBytes(rawOverride) : lastCommittedBytes;
    return buildStorageUsageSnapshot(
      currentBackend(),
      usedBytes,
      currentSoftLimit(),
      currentHardLimit()
    );
  };

  const canFitRaw = (raw: string) => {
    const usage = measureUsage(raw);
    return {
      allowed: usage.usedBytes <= currentHardLimit(),
      usage,
    };
  };

  const syncLocalMirrorBestEffort = (raw: string) => {
    if (!options.fallbackStorage) return;
    const bytes = estimateStorageBytes(raw);
    try {
      if (bytes <= LOCAL_STORAGE_SOFT_LIMIT_BYTES) {
        options.fallbackStorage.setItem(storageKey, raw);
      } else {
        // Large dataset lives authoritatively in IndexedDB; remove smaller stale LS copy so LS never bloats or misleads startup
        options.fallbackStorage.removeItem(storageKey);
      }
    } catch {
      // Never fail an already-committed IndexedDB write because of LocalStorage limits
      try {
        options.fallbackStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
    }
  };

  const enqueueWrite = <T,>(task: () => Promise<T>): Promise<T> => {
    const next = writeChain.then(task, task);
    writeChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };

  const saveRawAsync = (raw: string): Promise<StorageWriteResult> =>
    enqueueWrite(async () => {
      if (!activeDriver) {
        const res = fallbackAdapter.saveRaw(raw);
        if (res.ok) {
          lastCommittedBytes = res.usage.usedBytes;
        }
        return res;
      }

      const check = canFitRaw(raw);
      if (!check.allowed) {
        return {
          ok: false,
          code: 'STORAGE_QUOTA_EXCEEDED',
          error: `IndexedDB 本地存储容量超限（预计占用 ${formatStorageBytes(
            check.usage.usedBytes
          )}，安全上限 ${formatStorageBytes(
            currentHardLimit()
          )}），已中止写入以保护现有学习记录。请先导出 JSON 备份。`,
          usage: check.usage,
        };
      }

      const metaJson = JSON.stringify({
        storageSchema: 1,
        byteSize: check.usage.usedBytes,
        updatedAt: new Date().toISOString(),
      });

      try {
        await activeDriver.putTransaction([
          { key: INDEXEDDB_STATE_KEY, value: raw },
          { key: INDEXEDDB_META_KEY, value: metaJson },
        ]);
        lastCommittedBytes = check.usage.usedBytes;
        syncLocalMirrorBestEffort(raw);
        return {
          ok: true,
          usage: buildStorageUsageSnapshot(
            'indexeddb',
            lastCommittedBytes,
            idbSoftLimit,
            idbHardLimit
          ),
        };
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'IndexedDB 事务写入被中止';
        const quota = isQuotaError(err);
        return {
          ok: false,
          code: quota ? 'STORAGE_QUOTA_EXCEEDED' : 'STORAGE_WRITE_ERROR',
          error: quota
            ? `浏览器 IndexedDB 存储空间不足（${detail.slice(0, 60)}），事务已回滚，原有学习数据保持不变。请先在「设置」导出 JSON 备份。`
            : `IndexedDB 事务写入失败并已回滚（${detail.slice(0, 60)}），原有学习数据保持不变。建议先在「设置」导出 JSON 备份。`,
          usage: measureUsage(),
        };
      }
    });

  const hydrateAsync = async (): Promise<HydrateStorageResult> => {
    if (!activeDriver) {
      const lsRaw = fallbackAdapter.loadRaw();
      lastCommittedBytes = estimateStorageBytes(lsRaw ?? '');
      return {
        raw: lsRaw,
        source: lsRaw ? 'localStorage-fallback' : 'empty',
        migratedFromLocalStorage: false,
        usage: measureUsage(lsRaw ?? ''),
      };
    }

    try {
      const idbRaw = await activeDriver.get(INDEXEDDB_STATE_KEY);
      if (idbRaw !== null) {
        lastCommittedBytes = estimateStorageBytes(idbRaw);
        return {
          raw: idbRaw,
          source: 'indexeddb',
          migratedFromLocalStorage: false,
          usage: measureUsage(idbRaw),
        };
      }

      // IndexedDB is empty: automatically migrate legacy LocalStorage payload into IndexedDB
      const legacyRaw = fallbackAdapter.loadRaw();
      if (legacyRaw !== null) {
        const bytes = estimateStorageBytes(legacyRaw);
        const metaJson = JSON.stringify({
          storageSchema: 1,
          byteSize: bytes,
          migratedFromLocalStorage: true,
          updatedAt: new Date().toISOString(),
        });
        await activeDriver.putTransaction([
          { key: INDEXEDDB_STATE_KEY, value: legacyRaw },
          { key: INDEXEDDB_META_KEY, value: metaJson },
        ]);
        lastCommittedBytes = bytes;
        return {
          raw: legacyRaw,
          source: 'migrated-localStorage',
          migratedFromLocalStorage: true,
          usage: measureUsage(legacyRaw),
        };
      }

      lastCommittedBytes = 0;
      return {
        raw: null,
        source: 'empty',
        migratedFromLocalStorage: false,
        usage: measureUsage(''),
      };
    } catch {
      // IndexedDB failed to open/read (e.g., restricted private mode) -> gracefully degrade to LocalStorage
      activeDriver = null;
      const lsRaw = fallbackAdapter.loadRaw();
      lastCommittedBytes = estimateStorageBytes(lsRaw ?? '');
      return {
        raw: lsRaw,
        source: lsRaw ? 'localStorage-fallback' : 'empty',
        migratedFromLocalStorage: false,
        usage: measureUsage(lsRaw ?? ''),
      };
    }
  };

  const loadRawAsync = async (): Promise<string | null> => {
    const res = await hydrateAsync();
    return res.raw;
  };

  const saveCorruptBackupAsync = async (raw: string): Promise<void> => {
    fallbackAdapter.saveCorruptBackup(raw);
    if (!activeDriver) return;
    try {
      await activeDriver.putTransaction([{ key: INDEXEDDB_CORRUPT_KEY, value: raw }]);
    } catch {
      // ignore secondary backup failure
    }
  };

  const clearCorruptBackupAsync = async (): Promise<void> => {
    fallbackAdapter.clearCorruptBackup();
    if (!activeDriver) return;
    try {
      await activeDriver.delete(INDEXEDDB_CORRUPT_KEY);
    } catch {
      // ignore
    }
  };

  return {
    get backend() {
      return currentBackend();
    },
    get softLimitBytes() {
      return currentSoftLimit();
    },
    get hardLimitBytes() {
      return currentHardLimit();
    },
    get isAsyncHydrationRequired() {
      return activeDriver !== null;
    },
    loadRaw: () => fallbackAdapter.loadRaw(),
    saveRaw: (raw: string) => {
      // Synchronous shim for legacy callers; kicks off IndexedDB write when available
      if (activeDriver) {
        const check = canFitRaw(raw);
        if (!check.allowed) {
          return {
            ok: false,
            code: 'STORAGE_QUOTA_EXCEEDED',
            error: `IndexedDB 本地存储容量超限（预计占用 ${formatStorageBytes(
              check.usage.usedBytes
            )}），写入已取消。`,
            usage: check.usage,
          };
        }
        void saveRawAsync(raw);
        return { ok: true, usage: check.usage };
      }
      return fallbackAdapter.saveRaw(raw);
    },
    canFitRaw,
    saveCorruptBackup: (raw: string) => {
      void saveCorruptBackupAsync(raw);
    },
    clearCorruptBackup: () => {
      void clearCorruptBackupAsync();
    },
    measureUsage,
    hydrateAsync,
    loadRawAsync,
    saveRawAsync,
    saveCorruptBackupAsync,
    clearCorruptBackupAsync,
  };
}

export function createBrowserStudyStorageAdapter(): HybridStudyStorageAdapter {
  const hasWindow = typeof window !== 'undefined';
  const hasIdb = hasWindow && typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;
  const fallbackStorage = hasWindow ? window.localStorage : null;
  return createHybridStudyStorageAdapter({
    driver: hasIdb ? createBrowserIndexedDbDriver() : null,
    fallbackStorage,
  });
}
