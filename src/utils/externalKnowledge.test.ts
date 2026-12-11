import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createDefaultState } from '../hooks/useStudyStore';
import { StudyBackupSchema } from '../schemas/aiSchemas';
import {
  buildExternalTaxonomy,
  buildFeedbackExportPayload,
  createKnowledgeFeedbackRecord,
  getRelatedExternalKnowledge,
  mergeExternalKnowledgePackage,
  parseExternalKnowledgePackage,
} from './externalKnowledge';
import { computeSubjectMastery, getDueCards, isCardDue, reviewFlashcard } from './fsrsEngine';
import { buildTimedReviewQueue } from './knowledgeSearch';
import {
  loadPersistedStateSafely,
  migrateStudyState,
  STORAGE_KEY,
  type StorageLike,
} from './studyMigration';

const REAL_BETA_PACK_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/nurnote-knowledge-beta-0.1_07b973e6.json'
);

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('parses and validates the real attached nurnote-knowledge-beta-0.1.json package', () => {
  const raw = fs.readFileSync(REAL_BETA_PACK_PATH, 'utf8');
  const parsed = parseExternalKnowledgePackage(raw);

  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  assert.equal(parsed.data.schema_version, 'knowledge-beta-0.1');
  assert.equal(parsed.data.package_id, 'nurnote-private-beta-20261210-v01');
  assert.equal(parsed.data.production_release_status, 'blocked');
  assert.equal(parsed.data.facts.length, 50);
  assert.equal(parsed.data.cards.length, 50);
  assert.equal(Object.keys(parsed.data.sources).length, 4);

  const distinctCandidates = new Set(parsed.data.facts.map((f) => f.candidate_id));
  assert.equal(distinctCandidates.size, 27);
});

test('rejects invalid JSON, dangling fact_id, and unknown source references', () => {
  const badJson = parseExternalKnowledgePackage('{not-json');
  assert.equal(badJson.ok, false);

  const raw = fs.readFileSync(REAL_BETA_PACK_PATH, 'utf8');
  const brokenFactRef = JSON.parse(raw);
  brokenFactRef.cards[0].fact_id = 'fact:does-not-exist';
  const res1 = parseExternalKnowledgePackage(JSON.stringify(brokenFactRef));
  assert.equal(res1.ok, false);
  if (!res1.ok) {
    assert.match(res1.error, /不存在的知识事实/);
  }

  const brokenSourceRef = JSON.parse(raw);
  brokenSourceRef.facts[0].evidence_refs[0].source = 'UNKNOWN-SRC';
  const res2 = parseExternalKnowledgePackage(JSON.stringify(brokenSourceRef));
  assert.equal(res2.ok, false);
  if (!res2.ok) {
    assert.match(res2.error, /未定义的来源/);
  }
});

test('merges real beta package without touching built-in data and preserves FSRS/star/pause on incremental update', () => {
  const raw = fs.readFileSync(REAL_BETA_PACK_PATH, 'utf8');
  const parsed = parseExternalKnowledgePackage(raw);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const baseState = createDefaultState();
  const initialBuiltinCardCount = baseState.cards.length;
  const now1 = new Date('2026-12-10T08:00:00.000Z');

  // 1. Initial import
  const firstMerge = mergeExternalKnowledgePackage(
    baseState.cards,
    baseState.externalKnowledge,
    parsed.data,
    now1
  );

  assert.equal(firstMerge.summary.isUpdate, false);
  assert.equal(firstMerge.summary.addedCards, 50);
  assert.equal(firstMerge.summary.addedFacts, 50);
  assert.equal(firstMerge.summary.distinctCandidateIds, 27);
  assert.equal(firstMerge.summary.totalSources, 4);
  assert.equal(firstMerge.nextCards.length, initialBuiltinCardCount + 50);

  // Every newly imported external card must be immediately due at `now1` (never scheduled in the future)
  const importedExternalCards = firstMerge.nextCards.filter((c) => c.source === 'external-pack');
  assert.equal(importedExternalCards.length, 50);
  assert.equal(getDueCards(importedExternalCards, now1).length, 50);

  // Built-in cards remain untouched
  for (let i = 0; i < initialBuiltinCardCount; i++) {
    assert.equal(firstMerge.nextCards[i].id, baseState.cards[i].id);
    assert.equal(firstMerge.nextCards[i].back, baseState.cards[i].back);
  }

  // 2. Simulate user FSRS review + star on first external card, and suspend second external card
  const targetCardId = parsed.data.cards[0].id;
  const pausedCardId = parsed.data.cards[1].id;
  const reviewTime = new Date('2026-12-10T09:30:00.000Z');

  const userProgressedCards = firstMerge.nextCards.map((c) => {
    if (c.id === targetCardId) {
      return { ...reviewFlashcard(c, 'Good', reviewTime), starred: true };
    }
    if (c.id === pausedCardId) {
      return {
        ...c,
        suspended: true,
        suspendedReason: '疑似知识错误：待确认',
        suspendedAt: reviewTime.toISOString(),
      };
    }
    return c;
  });

  const reviewedBeforeUpdate = userProgressedCards.find((c) => c.id === targetCardId)!;
  assert.equal(reviewedBeforeUpdate.fsrs.reps, 1);
  assert.equal(reviewedBeforeUpdate.starred, true);

  // 3. Simulate incremental package update (revision 1 -> 2, updated answer text + 1 brand-new card/fact)
  const v2Pkg = JSON.parse(raw);
  v2Pkg.cards[0].revision = 2;
  v2Pkg.cards[0].back = '心肌缺血可削弱心肌收缩与泵血功能（修订版）。';
  v2Pkg.facts[0].revision = 2;
  v2Pkg.facts.push({
    ...v2Pkg.facts[0],
    id: 'fact:hf-draft-v2-extra',
    revision: 1,
    statement: '新增增量测试知识事实。',
  });
  v2Pkg.cards.push({
    id: 'hf-card-v2-extra',
    fact_id: 'fact:hf-draft-v2-extra',
    type: 'basic',
    front: '新增增量测试卡片问题？',
    back: '新增增量测试卡片答案。',
    revision: 1,
    feedback_enabled: true,
  });

  const parsedV2 = parseExternalKnowledgePackage(JSON.stringify(v2Pkg));
  assert.equal(parsedV2.ok, true);
  if (!parsedV2.ok) return;

  const secondMerge = mergeExternalKnowledgePackage(
    userProgressedCards,
    firstMerge.nextExternalKnowledge,
    parsedV2.data,
    new Date('2026-12-11T08:00:00.000Z')
  );

  assert.equal(secondMerge.summary.isUpdate, true);
  assert.equal(secondMerge.summary.addedCards, 1);
  assert.equal(secondMerge.summary.updatedCards, 1);
  assert.equal(secondMerge.summary.unchangedCards, 49);
  assert.equal(secondMerge.nextCards.length, initialBuiltinCardCount + 51);

  const updatedTarget = secondMerge.nextCards.find((c) => c.id === targetCardId)!;
  assert.equal(updatedTarget.back, '心肌缺血可削弱心肌收缩与泵血功能（修订版）。');
  assert.equal(updatedTarget.externalMeta?.revision, 2);
  // User FSRS learning history and star MUST be preserved verbatim
  assert.equal(updatedTarget.fsrs.reps, reviewedBeforeUpdate.fsrs.reps);
  assert.equal(updatedTarget.fsrs.due, reviewedBeforeUpdate.fsrs.due);
  assert.equal(updatedTarget.fsrs.stability, reviewedBeforeUpdate.fsrs.stability);
  assert.equal(updatedTarget.starred, true);

  // Suspended card state MUST also be preserved across incremental updates
  const updatedPaused = secondMerge.nextCards.find((c) => c.id === pausedCardId)!;
  assert.equal(updatedPaused.suspended, true);
  assert.equal(updatedPaused.suspendedReason, '疑似知识错误：待确认');
});

test('organizes external taxonomy by discipline/chapter/candidate and resolves related knowledge', () => {
  const raw = fs.readFileSync(REAL_BETA_PACK_PATH, 'utf8');
  const parsed = parseExternalKnowledgePackage(raw);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const baseState = createDefaultState();
  const merged = mergeExternalKnowledgePackage(
    baseState.cards,
    baseState.externalKnowledge,
    parsed.data,
    new Date('2026-12-10T08:00:00.000Z')
  );

  const externalCards = merged.nextCards.filter((c) => c.source === 'external-pack');
  const taxonomy = buildExternalTaxonomy(
    merged.nextExternalKnowledge.facts,
    externalCards,
    new Date('2026-12-10T09:00:00.000Z')
  );

  assert.equal(taxonomy.length, 5);
  const bySection = Object.fromEntries(taxonomy.map((s) => [s.section, s.factCount]));
  assert.deepEqual(bySection, {
    内科护理学: 28,
    妇产科护理学: 9,
    儿科护理学: 6,
    外科护理学: 5,
    基础护理学: 2,
  });

  // Heart failure candidate has multiple sibling facts under the same candidate_id
  const related = getRelatedExternalKnowledge(
    'fact:hf-draft-ischemia',
    merged.nextExternalKnowledge.facts,
    externalCards
  );
  assert.ok(related.sameCandidate.length >= 2);
  assert.ok(related.sameCandidate.every((r) => r.fact.id !== 'fact:hf-draft-ischemia'));
});

test('suspending a card excludes it from due queues, timed micro-sessions, mastery stats, and activeSession', () => {
  const baseState = createDefaultState();
  const now = new Date('2026-12-10T10:00:00.000Z');
  const pausedId = baseState.cards[0].id;

  const cardsWithPause = baseState.cards.map((c) =>
    c.id === pausedId ? { ...c, suspended: true, suspendedReason: '疑似知识错误' } : c
  );

  assert.equal(isCardDue(cardsWithPause[0], now), false);
  const due = getDueCards(cardsWithPause, now);
  assert.equal(due.some((c) => c.id === pausedId), false);

  const timedQueue = buildTimedReviewQueue(cardsWithPause, 5, now);
  assert.equal(timedQueue.some((c) => c.id === pausedId), false);

  const statsBefore = computeSubjectMastery(baseState.cards, now);
  const statsAfter = computeSubjectMastery(cardsWithPause, now);
  const sub = baseState.cards[0].subject;
  assert.equal(
    statsAfter.find((s) => s.subject === sub)!.totalCards,
    statsBefore.find((s) => s.subject === sub)!.totalCards - 1
  );

  // Active micro-session sanitization drops suspended cards cleanly
  const migrated = migrateStudyState(
    {
      ...baseState,
      cards: cardsWithPause,
      activeSession: {
        durationMin: 1,
        cardIds: [pausedId, baseState.cards[1].id, baseState.cards[2].id],
        completedIds: [],
        requeuedIds: [],
        startedAt: now.toISOString(),
      },
    },
    baseState
  );
  assert.ok(migrated.activeSession);
  assert.equal(migrated.activeSession?.cardIds.includes(pausedId), false);
});

test('feedback creation enforces patient privacy guard and exports feedback_contract-compliant JSON', () => {
  const raw = fs.readFileSync(REAL_BETA_PACK_PATH, 'utf8');
  const parsed = parseExternalKnowledgePackage(raw);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const baseState = createDefaultState();
  const merged = mergeExternalKnowledgePackage(
    baseState.cards,
    baseState.externalKnowledge,
    parsed.data,
    new Date('2026-12-10T08:00:00.000Z')
  );

  const extCard = merged.nextCards.find((c) => c.source === 'external-pack')!;
  const extFact = merged.nextExternalKnowledge.facts[extCard.externalMeta!.factId];

  // Rejects PHI (e.g. phone number or hospitalization number)
  const phiAttempt = createKnowledgeFeedbackRecord({
    card: extCard,
    fact: extFact,
    category: '疑似知识错误',
    comment: '住院号：ZY20261210 手机号 13812345678 患者有这个症状',
    pauseCard: true,
  });
  assert.equal(phiAttempt.ok, false);

  // Accepts clean feedback
  const validFeedback = createKnowledgeFeedbackRecord({
    card: extCard,
    fact: extFact,
    category: '疑似知识错误',
    comment: '建议补充国内203护师教材对应术语表述，以便考纲核对。',
    pauseCard: true,
  });
  assert.equal(validFeedback.ok, true);
  if (!validFeedback.ok) return;

  const payload = buildFeedbackExportPayload(
    [validFeedback.record],
    merged.nextExternalKnowledge
  );
  assert.equal(payload.total_feedbacks, 1);
  assert.equal(payload.items[0].card_id, extCard.id);
  assert.equal(payload.items[0].revision, extCard.externalMeta!.revision);
  assert.equal(payload.items[0].origin_record_sha256, extFact.origin_record_sha256);
  assert.equal(payload.items[0].category, '疑似知识错误');
  assert.equal(payload.items[0].card_paused, true);
  assert.equal(payload.items[0].original_summary.front, extCard.front);
  assert.equal(payload.items[0].package_id, 'nurnote-private-beta-20261210-v01');
});

test('persists imported external knowledge, reviews, pauses, and feedback safely across localStorage reload and backup schema', () => {
  const raw = fs.readFileSync(REAL_BETA_PACK_PATH, 'utf8');
  const parsed = parseExternalKnowledgePackage(raw);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const defaults = createDefaultState();
  const merged = mergeExternalKnowledgePackage(
    defaults.cards,
    defaults.externalKnowledge,
    parsed.data,
    new Date('2026-12-10T08:00:00.000Z')
  );

  const extCard = merged.nextCards.find((c) => c.source === 'external-pack')!;
  const extFact = merged.nextExternalKnowledge.facts[extCard.externalMeta!.factId];
  const fb = createKnowledgeFeedbackRecord({
    card: extCard,
    fact: extFact,
    category: '表述不清',
    comment: '题干范围较宽，建议限定具体临床情境。',
    pauseCard: true,
  });
  assert.equal(fb.ok, true);
  if (!fb.ok) return;

  const persisted = {
    ...defaults,
    cards: merged.nextCards.map((c) =>
      c.id === extCard.id
        ? { ...c, suspended: true, suspendedReason: '表述不清', suspendedAt: fb.record.created_at }
        : c
    ),
    externalKnowledge: {
      ...merged.nextExternalKnowledge,
      feedbacks: [fb.record],
    },
  };

  const storage = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify(persisted),
  });

  const reloaded = loadPersistedStateSafely(storage, defaults);
  assert.equal(reloaded.corruptBackupRaw, null);
  assert.equal(reloaded.state.cards.length, defaults.cards.length + 50);
  assert.equal(Object.keys(reloaded.state.externalKnowledge?.facts ?? {}).length, 50);
  assert.equal(reloaded.state.externalKnowledge?.feedbacks.length, 1);
  assert.equal(
    reloaded.state.cards.find((c) => c.id === extCard.id)?.suspended,
    true
  );

  // Also passes StudyBackupSchema validation
  const backupCheck = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    data: reloaded.state,
  });
  assert.equal(backupCheck.success, true);
});
