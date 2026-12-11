import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultState } from '../hooks/useStudyStore';
import type { ExternalKnowledgeCardInput, ExternalKnowledgeFact, NursingSubject } from '../types/study';
import { computeExternalPackageSha256 } from './canonicalSha256';
import { mergeExternalKnowledgePackage } from './externalKnowledge';
import {
  createHybridStudyStorageAdapter,
  createMemoryIndexedDbDriver,
  INDEXEDDB_HARD_LIMIT_BYTES,
  INDEXEDDB_META_KEY,
  INDEXEDDB_STATE_KEY,
} from './indexedDbStorage';
import {
  parsePersistedStateRawSafely,
  STORAGE_KEY,
  type StorageLike,
} from './studyMigration';
import { LOCAL_STORAGE_HARD_LIMIT_BYTES } from './studyStorage';

function createMapLocalStorage(initial: Record<string, string> = {}): StorageLike & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

test('IndexedDB hybrid adapter commits transactionally, rolls back on failure, migrates legacy LocalStorage, and falls back gracefully', async () => {
  // 1. Legacy LocalStorage -> IndexedDB one-time migration on hydrateAsync
  const legacyPayload = JSON.stringify({ seededVersion: 6, migratedCheck: true });
  const ls = createMapLocalStorage({ [STORAGE_KEY]: legacyPayload });
  const idbDriver = createMemoryIndexedDbDriver();

  const adapter = createHybridStudyStorageAdapter({
    driver: idbDriver,
    fallbackStorage: ls,
  });

  assert.equal(adapter.backend, 'indexeddb');
  assert.equal(adapter.isAsyncHydrationRequired, true);

  const hydrated1 = await adapter.hydrateAsync();
  assert.equal(hydrated1.source, 'migrated-localStorage');
  assert.equal(hydrated1.migratedFromLocalStorage, true);
  assert.equal(hydrated1.raw, legacyPayload);
  assert.equal(idbDriver.dump()[INDEXEDDB_STATE_KEY], legacyPayload);
  assert.ok(idbDriver.dump()[INDEXEDDB_META_KEY]);

  // 2. Subsequent hydrateAsync reads directly from IndexedDB
  const hydrated2 = await adapter.hydrateAsync();
  assert.equal(hydrated2.source, 'indexeddb');
  assert.equal(hydrated2.migratedFromLocalStorage, false);
  assert.equal(hydrated2.raw, legacyPayload);

  // 3. Transactional write updates both state and meta
  const updatedPayload = JSON.stringify({ seededVersion: 6, step: 'v2' });
  const saveOk = await adapter.saveRawAsync(updatedPayload);
  assert.equal(saveOk.ok, true);
  assert.equal(idbDriver.dump()[INDEXEDDB_STATE_KEY], updatedPayload);

  // 4. Simulated IndexedDB QuotaExceededError / abort rolls back cleanly without corrupting committed state
  idbDriver.setBeforePut(() => {
    const err = new Error('QuotaExceededError: disk full');
    err.name = 'QuotaExceededError';
    throw err;
  });
  const saveFail = await adapter.saveRawAsync(JSON.stringify({ seededVersion: 6, step: 'should-rollback' }));
  assert.equal(saveFail.ok, false);
  if (!saveFail.ok) {
    assert.equal(saveFail.code, 'STORAGE_QUOTA_EXCEEDED');
  }
  assert.equal(idbDriver.dump()[INDEXEDDB_STATE_KEY], updatedPayload);

  // 5. Hard cap protection (> 64 MiB) rejects cleanly before touching IndexedDB
  idbDriver.setBeforePut(undefined);
  const tinyCapAdapter = createHybridStudyStorageAdapter({
    driver: idbDriver,
    fallbackStorage: ls,
    softLimitBytes: 512,
    hardLimitBytes: 1024,
  });
  const overCap = await tinyCapAdapter.saveRawAsync('x'.repeat(600));
  assert.equal(overCap.ok, false);
  if (!overCap.ok) {
    assert.equal(overCap.code, 'STORAGE_QUOTA_EXCEEDED');
  }

  // 6. Graceful degradation to LocalStorage if IndexedDB is blocked/unavailable
  const brokenDriver = createMemoryIndexedDbDriver({}, { failOnGet: true });
  const fallbackLs = createMapLocalStorage({ [STORAGE_KEY]: '{"fallback":true}' });
  const degradedAdapter = createHybridStudyStorageAdapter({
    driver: brokenDriver,
    fallbackStorage: fallbackLs,
  });
  const degradedHydrate = await degradedAdapter.hydrateAsync();
  assert.equal(degradedHydrate.source, 'localStorage-fallback');
  assert.equal(degradedHydrate.raw, '{"fallback":true}');
  assert.equal(degradedAdapter.backend, 'localStorage');
});

test('IndexedDB hybrid adapter persists and restores 3,000-card dataset (> 12 MiB UTF-16) that exceeds LocalStorage 4.5 MiB cap', async () => {
  const defaults = createDefaultState();
  const subjects: NursingSubject[] = ['基础知识', '相关专业知识', '专业知识', '专业实践能力'];
  const facts: ExternalKnowledgeFact[] = [];
  const cards: ExternalKnowledgeCardInput[] = [];

  for (let i = 0; i < 3000; i++) {
    const factId = `fact:idb-3k-${String(i).padStart(4, '0')}`;
    const cardId = `card-idb-3k-${String(i).padStart(4, '0')}`;
    const subj = subjects[i % 4];
    facts.push({
      id: factId,
      revision: 1,
      candidate_id: `cand:idb-${Math.floor(i / 3)}`,
      candidate_path: ['内科护理学', '循环系统', '心力衰竭', `维度${i % 4}`],
      requirement: '掌握',
      statement: `IndexedDB 大规模容量验收事实 #${i}：监测生命体征与体位护理要点。`,
      evidence_refs: [
        {
          id: `ev:${factId}`,
          source: 'SRC-IDB',
          locator: '第1章',
          pages: [1],
          body_sha256: 'c'.repeat(64),
        },
      ],
      origin_record_sha256: 'd'.repeat(64),
      review_status: 'pending',
      exam_alignment: 'candidate_not_confirmed',
      distribution: 'private_beta_only',
      production_release_status: 'blocked',
      subject: subj,
      exam_subjects: [subj],
    });
    cards.push({
      id: cardId,
      fact_id: factId,
      type: 'basic',
      front: `大规模测试题 #${i}：护理监测重点是什么？`,
      back: `大规模测试答 #${i}：保持气道通畅并监测生命体征。`,
      revision: 1,
      feedback_enabled: true,
    });
  }

  const basePkg = {
    schema_version: 'knowledge-beta-0.2',
    package_id: 'nurnote-idb-bench-3000-v01',
    package_family: 'nurnote-idb-bench',
    release_sequence: 1,
    date: '2026-12-11',
    language: 'zh-CN',
    notice: '压测知识包',
    production_release_status: 'blocked',
    sources: {
      'SRC-IDB': { title: '压测来源' },
    },
    facts,
    cards,
  };
  const signedPkg = {
    ...basePkg,
    package_sha256: computeExternalPackageSha256(basePkg),
  };

  const merged = mergeExternalKnowledgePackage(
    defaults.cards,
    defaults.externalKnowledge,
    signedPkg,
    new Date('2026-12-11T08:00:00.000Z')
  );
  assert.equal(merged.ok, true);
  if (!merged.ok) return;

  const fullState = {
    ...defaults,
    cards: merged.nextCards,
    externalKnowledge: merged.nextExternalKnowledge,
  };
  const serialized = JSON.stringify(fullState);
  const utf16Bytes = serialized.length * 2;
  assert.ok(
    utf16Bytes > LOCAL_STORAGE_HARD_LIMIT_BYTES,
    `Expected > 4.5 MiB UTF-16, got ${(utf16Bytes / 1024 / 1024).toFixed(2)} MiB`
  );
  assert.ok(utf16Bytes < INDEXEDDB_HARD_LIMIT_BYTES);

  const ls = createMapLocalStorage({ [STORAGE_KEY]: '{"staleSmall":true}' });
  const idbDriver = createMemoryIndexedDbDriver();
  const adapter = createHybridStudyStorageAdapter({
    driver: idbDriver,
    fallbackStorage: ls,
  });

  const saved = await adapter.saveRawAsync(serialized);
  assert.equal(saved.ok, true, '3,000-card state (~12 MiB) MUST commit cleanly to IndexedDB');
  if (saved.ok) {
    assert.equal(saved.usage.backend, 'indexeddb');
    assert.equal(saved.usage.level, 'ok');
  }
  // Oversized payload removes stale LocalStorage key so LocalStorage never overflows
  assert.equal(ls.getItem(STORAGE_KEY), null);

  // Hydrate back & validate via parsePersistedStateRawSafely
  const reloadedRaw = await adapter.loadRawAsync();
  assert.ok(reloadedRaw);
  const parsedBack = parsePersistedStateRawSafely(reloadedRaw, defaults);
  assert.equal(parsedBack.corruptBackupRaw, null);
  assert.equal(
    parsedBack.state.cards.filter((c) => c.source === 'external-pack').length,
    3000
  );
});
