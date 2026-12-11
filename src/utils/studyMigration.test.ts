import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_KNOWLEDGE_ENTRIES } from '../data/knowledgeDictionarySeed';
import {
  createSeedFlashcards,
  SEED_CASES,
  SEED_MISTAKES,
  SEED_PODCASTS,
} from '../data/nursingSeed';
import { PersistedStateSchema } from '../schemas/aiSchemas';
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

test('default seed state passes strict PersistedStateSchema validation and includes v5 medicalSources', () => {
  const defaults = makeDefaults();
  const parsed = PersistedStateSchema.safeParse(defaults);
  assert.equal(parsed.success, true, parsed.success ? '' : JSON.stringify(parsed.error.issues));

  const highRiskIds = [
    'ke-acute-lhf',
    'ke-copd-o2',
    'ke-pancreatitis',
    'ke-hepatic-encephalopathy',
    'ke-penicillin',
    'ke-transfusion',
  ];
  for (const id of highRiskIds) {
    const entry = defaults.knowledgeEntries.find((e) => e.id === id);
    assert.ok(entry, `Missing seed entry ${id}`);
    assert.ok(entry.medicalSources && entry.medicalSources.length > 0, `Missing medicalSources on ${id}`);
    const hasOfficialHttpsUrl = entry.medicalSources.some(
      (src) => typeof src.url === 'string' && src.url.startsWith('https://')
    );
    assert.equal(hasOfficialHttpsUrl, true, `Missing official https URL in medicalSources on ${id}`);
  }

  // Spot-check key v5 medical accuracy revisions
  const he = defaults.knowledgeEntries.find((e) => e.id === 'ke-hepatic-encephalopathy')!;
  assert.match(he.clinicalUpdate ?? '', /门诊肝性脑病/);
  const transfusion = defaults.knowledgeEntries.find((e) => e.id === 'ke-transfusion')!;
  assert.match(transfusion.keyPoints.join(' '), /保留血袋/);
  assert.match(transfusion.clinicalUpdate ?? '', /2026/);
  const penicillin = defaults.knowledgeEntries.find((e) => e.id === 'ke-penicillin')!;
  assert.match(penicillin.keyPoints.join(' '), /成人/);
});

test('migrateStudyState upgrades v1/v2/v4 data while preserving FSRS history and user-verified edits', () => {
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
    medicalSources: undefined,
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

  // Unedited builtin ke-pancreatitis gets updated clinicalUpdate + medicalSources while preserving user star
  const refreshedBuiltin = migrated.knowledgeEntries.find((e) => e.id === 'ke-pancreatitis');
  assert.ok(refreshedBuiltin?.clinicalUpdate && refreshedBuiltin.clinicalUpdate.length > 10);
  assert.ok(refreshedBuiltin?.medicalSources && refreshedBuiltin.medicalSources.length > 0);
  assert.equal(refreshedBuiltin?.starred, true);
});

test('loadPersistedStateSafely preserves syntax-corrupt and structurally-corrupt JSON under CORRUPT_BACKUP_KEY', () => {
  const defaults = makeDefaults();

  // Case 1: Invalid JSON syntax
  const storage1 = new MemoryStorage();
  const corruptSyntax = '{ "profile": "broken_json_missing_brace"';
  storage1.setItem(STORAGE_KEY, corruptSyntax);
  const res1 = loadPersistedStateSafely(storage1, defaults);
  assert.equal(res1.corruptBackupRaw, corruptSyntax);
  assert.equal(storage1.getItem(CORRUPT_BACKUP_KEY), corruptSyntax);
  assert.equal(res1.state.seededVersion, CURRENT_SEED_VERSION);

  // Case 2: Valid JSON syntax with broken inner objects (older seededVersion 4)
  const storage2 = new MemoryStorage();
  const corruptStructureV4 = '{"seededVersion":4,"cards":[{}],"knowledgeEntries":[{}]}';
  storage2.setItem(STORAGE_KEY, corruptStructureV4);
  const res2 = loadPersistedStateSafely(storage2, defaults);
  assert.equal(res2.corruptBackupRaw, corruptStructureV4);
  assert.equal(storage2.getItem(CORRUPT_BACKUP_KEY), corruptStructureV4);

  // Case 3: Valid JSON syntax with broken inner objects (current seededVersion 5)
  const storage3 = new MemoryStorage();
  const corruptStructureV5 = JSON.stringify({
    seededVersion: CURRENT_SEED_VERSION,
    cards: [{}],
    knowledgeEntries: [{}],
  });
  storage3.setItem(STORAGE_KEY, corruptStructureV5);
  const res3 = loadPersistedStateSafely(storage3, defaults);
  assert.equal(res3.corruptBackupRaw, corruptStructureV5);
  assert.equal(storage3.getItem(CORRUPT_BACKUP_KEY), corruptStructureV5);

  // Case 4: Current seededVersion with invalid profile field format
  const storage4 = new MemoryStorage();
  const badProfileRaw = JSON.stringify({
    ...defaults,
    profile: { ...defaults.profile, examDate: 'not-a-date' },
  });
  storage4.setItem(STORAGE_KEY, badProfileRaw);
  const res4 = loadPersistedStateSafely(storage4, defaults);
  assert.equal(res4.corruptBackupRaw, badProfileRaw);
  assert.equal(storage4.getItem(CORRUPT_BACKUP_KEY), badProfileRaw);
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

