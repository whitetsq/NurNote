import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_KNOWLEDGE_ENTRIES } from '../data/knowledgeDictionarySeed';
import {
  createSeedFlashcards,
  SEED_CASES,
  SEED_MISTAKES,
  SEED_PODCASTS,
} from '../data/nursingSeed';
import type { ActiveReviewSession } from '../types/study';
import {
  advanceMicroSession,
  CORRUPT_BACKUP_KEY,
  CURRENT_SEED_VERSION,
  loadPersistedStateSafely,
  migrateStudyState,
  STORAGE_KEY,
  type PersistedState,
} from './studyMigration';

function makeDefaults(): PersistedState {
  return {
    seededVersion: CURRENT_SEED_VERSION,
    profile: {
      examTrack: 'junior',
      examDate: '2027-04-18',
      shiftMode: 'day',
      streakDays: 0,
      lastActiveDate: '',
      darkMode: false,
      currentCourseSubject: '基础知识',
      currentCourseChapter: '循环系统 · 心力衰竭与用药',
      lastStudiedEntryId: undefined,
    },
    knowledgeEntries: SEED_KNOWLEDGE_ENTRIES.map((e) => ({ ...e })),
    cards: createSeedFlashcards(new Date('2026-12-01T08:00:00.000Z')),
    mistakes: SEED_MISTAKES.map((m) => ({ ...m })),
    cases: SEED_CASES.map((c) => ({ ...c })),
    podcasts: SEED_PODCASTS.map((p) => ({ ...p })),
    daily: {
      dateKey: '2026-12-05',
      cardsReviewed: 0,
      casesCompleted: 0,
      mistakesAnalyzed: 0,
      podcastsListened: 0,
    },
    activeSession: null,
  };
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

test('migrateStudyState upgrades v1/v2 data while preserving FSRS history and user-verified edits', () => {
  const defaults = makeDefaults();
  const oldCard = {
    ...defaults.cards[0],
    fsrs: {
      ...defaults.cards[0].fsrs,
      reps: 7,
      lapses: 2,
    },
    starred: true,
    cardKind: undefined,
    knowledgeEntryId: undefined,
    clozeText: undefined,
  };
  const customUserEntry = {
    ...defaults.knowledgeEntries[0],
    id: 'ke-acute-lhf',
    summary: '用户自己修订过的急性左心衰要点',
    verificationStatus: 'user-verified' as const,
    starred: true,
  };
  const outdatedBuiltinEntry = {
    ...defaults.knowledgeEntries.find((e) => e.id === 'ke-pancreatitis')!,
    clinicalUpdate: undefined,
    starred: true,
    verificationStatus: 'builtin' as const,
  };

  const migrated = migrateStudyState(
    {
      seededVersion: 2,
      profile: { ...defaults.profile, streakDays: 12 },
      knowledgeEntries: [customUserEntry, outdatedBuiltinEntry],
      cards: [oldCard],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: defaults.daily,
    },
    defaults
  );

  assert.equal(migrated.seededVersion, CURRENT_SEED_VERSION);
  assert.equal(migrated.profile.streakDays, 12);

  // Old card preserves FSRS reps/lapses and receives v3/v4 enrichment (knowledgeEntryId & cardKind)
  const migratedOldCard = migrated.cards.find((c) => c.id === oldCard.id);
  assert.ok(migratedOldCard);
  assert.equal(migratedOldCard.fsrs.reps, 7);
  assert.equal(migratedOldCard.fsrs.lapses, 2);
  assert.equal(migratedOldCard.starred, true);
  assert.ok(migratedOldCard.knowledgeEntryId);

  // User-verified edit on ke-acute-lhf is strictly preserved
  const keptUserEntry = migrated.knowledgeEntries.find((e) => e.id === 'ke-acute-lhf');
  assert.equal(keptUserEntry?.summary, '用户自己修订过的急性左心衰要点');
  assert.equal(keptUserEntry?.verificationStatus, 'user-verified');
  assert.equal(keptUserEntry?.starred, true);

  // Unedited builtin ke-pancreatitis gets updated clinicalUpdate while preserving user star
  const refreshedBuiltin = migrated.knowledgeEntries.find((e) => e.id === 'ke-pancreatitis');
  assert.ok(refreshedBuiltin?.clinicalUpdate && refreshedBuiltin.clinicalUpdate.length > 10);
  assert.equal(refreshedBuiltin?.starred, true);
});

test('loadPersistedStateSafely preserves corrupt JSON under CORRUPT_BACKUP_KEY and surfaces recovery flag', () => {
  const storage = new MemoryStorage();
  const corruptRaw = '{ "profile": "broken_json_missing_brace"';
  storage.setItem(STORAGE_KEY, corruptRaw);

  const defaults = makeDefaults();
  const res = loadPersistedStateSafely(storage, defaults);

  assert.equal(res.corruptBackupRaw, corruptRaw);
  assert.equal(storage.getItem(CORRUPT_BACKUP_KEY), corruptRaw);
  assert.equal(res.state.seededVersion, CURRENT_SEED_VERSION);
});

test('advanceMicroSession moves Again card to tail on first miss and avoids infinite loop on second Again', () => {
  const session: ActiveReviewSession = {
    durationMin: 1,
    cardIds: ['c1', 'c2', 'c3'],
    completedIds: [],
    requeuedIds: [],
    startedAt: '2026-12-05T08:00:00.000Z',
  };

  // First Again on c1: rotated to tail, c2 becomes next immediately
  const step1 = advanceMicroSession(session, 'c1', 'Again');
  assert.ok(step1);
  assert.deepEqual(step1.cardIds, ['c2', 'c3', 'c1']);
  assert.deepEqual(step1.completedIds, []);
  assert.deepEqual(step1.requeuedIds, ['c1']);

  // Good on c2 and c3
  const step2 = advanceMicroSession(step1, 'c2', 'Good');
  assert.ok(step2);
  const step3 = advanceMicroSession(step2, 'c3', 'Good');
  assert.ok(step3);
  assert.deepEqual(step3.completedIds, ['c2', 'c3']);

  // Second Again on c1 (already requeued once): completes slot cleanly instead of infinite loop
  const step4 = advanceMicroSession(step3, 'c1', 'Again');
  assert.equal(step4, null);
});
