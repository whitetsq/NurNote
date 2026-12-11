import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createDefaultState } from '../hooks/useStudyStore';
import { StudyBackupSchema } from '../schemas/aiSchemas';
import type {
  ExternalKnowledgeCardInput,
  ExternalKnowledgeFact,
  ExternalKnowledgePackageInput,
  NursingSubject,
} from '../types/study';
import type { PersistedState } from './studyMigration';
import { computeExternalPackageSha256 } from './canonicalSha256';
import {
  buildExternalTaxonomy,
  buildFeedbackExportPayload,
  comparePackageVersionOrder,
  createKnowledgeFeedbackRecord,
  derivePackageSeries,
  EXTERNAL_CARD_ID_PREFIX,
  getExternalUpstreamCardId,
  getRelatedExternalKnowledge,
  isCardRevoked,
  makeNamespacedExternalCardId,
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
import {
  createMemoryStorageAdapter,
  createStorageAdapter,
  LOCAL_STORAGE_HARD_LIMIT_BYTES,
  LOCAL_STORAGE_SOFT_LIMIT_BYTES,
  MAX_EXTERNAL_IMPORT_BYTES,
} from './studyStorage';

const LOCAL_PRIVATE_BETA_V01_PATH = path.resolve(
  process.cwd(),
  '.private-packs/nurnote-knowledge-beta-0.1.json'
);
const LOCAL_PRIVATE_BETA_V02_PREVIEW1_PATH = path.resolve(
  process.cwd(),
  '.private-packs/nurnote-knowledge-beta-0.2-preview1.json'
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

function signPackage<T extends Record<string, unknown>>(pkg: T): T & { package_sha256: string } {
  const copy = structuredClone(pkg);
  delete (copy as Record<string, unknown>).package_sha256;
  const sha = computeExternalPackageSha256(copy);
  return { ...copy, package_sha256: sha };
}

function makeFixtureFact(
  overrides: Partial<ExternalKnowledgeFact> & { id: string }
): ExternalKnowledgeFact {
  return {
    id: overrides.id,
    candidate_id: overrides.candidate_id ?? 'cand:hf-01',
    candidate_path: overrides.candidate_path ?? [
      '内科护理学',
      '循环系统疾病病人的护理',
      '心力衰竭',
      '临床表现',
    ],
    requirement: overrides.requirement ?? '掌握',
    statement: overrides.statement ?? '左心衰竭最典型的表现是不同程度的呼吸困难。',
    evidence_refs: overrides.evidence_refs ?? [
      {
        id: `ev:${overrides.id}`,
        source: 'SRC-01',
        locator: '第2章 循环系统',
        pages: [12],
        body_sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      },
    ],
    review_status: overrides.review_status ?? 'pending_medical_review',
    exam_alignment: overrides.exam_alignment ?? 'candidate_draft_unverified',
    distribution: overrides.distribution ?? 'private_beta_only',
    production_release_status: overrides.production_release_status ?? 'blocked',
    revision: overrides.revision ?? 1,
    origin_record_sha256:
      overrides.origin_record_sha256 ??
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ...(overrides.exam_subjects ? { exam_subjects: overrides.exam_subjects } : {}),
    ...(overrides.exam_subject ? { exam_subject: overrides.exam_subject } : {}),
    ...(overrides.lifecycle_status ? { lifecycle_status: overrides.lifecycle_status } : {}),
    ...(overrides.status ? { status: overrides.status } : {}),
    ...(overrides.revoked_reason ? { revoked_reason: overrides.revoked_reason } : {}),
    ...(overrides.superseded_by ? { superseded_by: overrides.superseded_by } : {}),
  };
}

function makeFixtureCard(
  overrides: Partial<ExternalKnowledgeCardInput> & { id: string; fact_id: string }
): ExternalKnowledgeCardInput {
  return {
    id: overrides.id,
    fact_id: overrides.fact_id,
    type: overrides.type ?? 'basic',
    front: overrides.front ?? '左心衰竭最典型的临床表现是什么？',
    back: overrides.back ?? '不同程度的呼吸困难（劳力性呼吸困难最早出现）。',
    revision: overrides.revision ?? 1,
    feedback_enabled: overrides.feedback_enabled ?? true,
    ...(overrides.exam_subjects ? { exam_subjects: overrides.exam_subjects } : {}),
    ...(overrides.exam_subject ? { exam_subject: overrides.exam_subject } : {}),
    ...(overrides.lifecycle_status ? { lifecycle_status: overrides.lifecycle_status } : {}),
    ...(overrides.status ? { status: overrides.status } : {}),
    ...(overrides.revoked_reason ? { revoked_reason: overrides.revoked_reason } : {}),
    ...(overrides.superseded_by ? { superseded_by: overrides.superseded_by } : {}),
  };
}

function makeSignedFixturePackage(
  overrides: Partial<Omit<ExternalKnowledgePackageInput, 'package_sha256'>> = {}
): ExternalKnowledgePackageInput {
  const fact1 = makeFixtureFact({ id: 'fact:hf-01' });
  const fact2 = makeFixtureFact({
    id: 'fact:hf-02',
    candidate_id: 'cand:hf-02',
    candidate_path: ['内科护理学', '循环系统疾病病人的护理', '心力衰竭', '用药护理'],
    statement: '洋地黄类药物给药前应监测脉率，成人脉率低于60次/分应暂停给药。',
  });
  const card1 = makeFixtureCard({ id: 'card-hf-01', fact_id: 'fact:hf-01' });
  const card2 = makeFixtureCard({
    id: 'card-hf-02',
    fact_id: 'fact:hf-02',
    front: '洋地黄给药前成人脉率低于多少次/分应暂停给药？',
    back: '脉率低于60次/分或节律发生明显变化时应暂停给药并报告医生。',
  });

  const base = {
    schema_version: overrides.schema_version ?? 'knowledge-beta-0.1',
    package_id: overrides.package_id ?? 'nurnote-private-beta-20261210-v01',
    ...(overrides.package_series ? { package_series: overrides.package_series } : {}),
    date: overrides.date ?? '2026-12-10',
    language: overrides.language ?? 'zh-CN',
    notice: overrides.notice ?? '私有试学版测试知识包，不用于临床决策。',
    production_release_status: overrides.production_release_status ?? 'blocked',
    feedback_contract: overrides.feedback_contract ?? {
      fields: ['card_id', 'revision', 'origin_record_sha256', 'category', 'comment'],
      categories: ['疑似知识错误', '表述不清', '来源存疑', '体验问题'],
      privacy: '禁止提交真实患者姓名、住院号、床号、身份证号或手机号。',
    },
    sources: overrides.sources ?? {
      'SRC-01': {
        title: '内科护理学参考教材',
        license: 'Private Trial',
        attribution: 'NurNote 上游知识库',
      },
    },
    facts: overrides.facts ?? [fact1, fact2],
    cards: overrides.cards ?? [card1, card2],
    ...(overrides.revoked_fact_ids ? { revoked_fact_ids: overrides.revoked_fact_ids } : {}),
    ...(overrides.revoked_card_ids ? { revoked_card_ids: overrides.revoked_card_ids } : {}),
    ...(overrides.revocations ? { revocations: overrides.revocations } : {}),
  };

  return signPackage(base) as ExternalKnowledgePackageInput;
}

function generateSyntheticScalePackage(count: number): ExternalKnowledgePackageInput {
  const disciplines = [
    ['内科护理学', '循环系统疾病病人的护理', '心力衰竭'],
    ['外科护理学', '普通外科疾病病人的护理', '急腹症'],
    ['妇产科护理学', '妊娠期并发症护理', '妊娠期高血压'],
    ['儿科护理学', '新生儿疾病护理', '新生儿黄疸'],
    ['基础护理学', '生命体征观察与护理', '给药与输血'],
  ];
  const subjects: NursingSubject[] = ['基础知识', '相关专业知识', '专业知识', '专业实践能力'];

  const facts: ExternalKnowledgeFact[] = [];
  const cards: ExternalKnowledgeCardInput[] = [];
  for (let i = 0; i < count; i++) {
    const disc = disciplines[i % disciplines.length];
    const factId = `fact:bench-${String(i).padStart(5, '0')}`;
    const cardId = `card-bench-${String(i).padStart(5, '0')}`;
    const candId = `cand:bench-${String(Math.floor(i / 2)).padStart(4, '0')}`;
    const subj = subjects[i % subjects.length];
    facts.push(
      makeFixtureFact({
        id: factId,
        candidate_id: candId,
        candidate_path: [disc[0], disc[1], disc[2], `考点维度${i % 4}`],
        statement: `模拟压测事实 #${i}：关键护理监测阈值与体位原则（仅用于容量与性能压测）。`,
        exam_subjects: i % 5 === 0 ? [subj, subjects[(i + 1) % subjects.length]] : [subj],
      })
    );
    cards.push(
      makeFixtureCard({
        id: cardId,
        fact_id: factId,
        front: `模拟压测题目 #${i}：该护理情境的首要观察要点是什么？`,
        back: `模拟压测答案 #${i}：保持气道通畅并监测生命体征变化。`,
        exam_subjects: i % 5 === 0 ? [subj, subjects[(i + 1) % subjects.length]] : [subj],
      })
    );
  }

  return makeSignedFixturePackage({
    schema_version: 'knowledge-bench-1.0',
    package_id: `nurnote-synthetic-bench-${count}-v01`,
    package_series: `nurnote-synthetic-bench-${count}`,
    facts,
    cards,
  });
}

// ============================================================================
// 1. Package parsing, SHA-256 verification & structural validation
// ============================================================================

test('rejects invalid JSON, wrong SHA-256 hash, missing hash, oversized payloads, dangling refs, and duplicate IDs', () => {
  // Invalid JSON
  const badJson = parseExternalKnowledgePackage('{not-json');
  assert.equal(badJson.ok, false);
  if (!badJson.ok) assert.equal(badJson.code, 'INVALID_JSON');

  // Oversized payload (> 4 MiB)
  const hugeRaw = 'x'.repeat(MAX_EXTERNAL_IMPORT_BYTES + 64);
  const tooBig = parseExternalKnowledgePackage(hugeRaw);
  assert.equal(tooBig.ok, false);
  if (!tooBig.ok) assert.equal(tooBig.code, 'PACKAGE_TOO_LARGE');

  // Wrong SHA-256 hash MUST be rejected BEFORE write
  const validPkg = makeSignedFixturePackage();
  const wrongHashPkg = {
    ...validPkg,
    package_sha256: '0'.repeat(64),
  };
  const wrongHashRes = parseExternalKnowledgePackage(JSON.stringify(wrongHashPkg));
  assert.equal(wrongHashRes.ok, false);
  if (!wrongHashRes.ok) assert.equal(wrongHashRes.code, 'SHA256_MISMATCH');

  // Tampered content with original hash MUST be rejected
  const tamperedPkg = structuredClone(validPkg);
  tamperedPkg.cards[0].back = '被篡改的医学答案';
  const tamperedRes = parseExternalKnowledgePackage(JSON.stringify(tamperedPkg));
  assert.equal(tamperedRes.ok, false);
  if (!tamperedRes.ok) assert.equal(tamperedRes.code, 'SHA256_MISMATCH');

  // Dangling fact_id (even with validly recomputed hash)
  const danglingFact = signPackage({
    ...validPkg,
    cards: [{ ...validPkg.cards[0], fact_id: 'fact:does-not-exist' }],
  });
  const res1 = parseExternalKnowledgePackage(JSON.stringify(danglingFact));
  assert.equal(res1.ok, false);
  if (!res1.ok) assert.equal(res1.code, 'SCHEMA_INVALID');

  // Unknown source ref
  const badSourceFacts = structuredClone(validPkg.facts);
  badSourceFacts[0].evidence_refs[0].source = 'UNKNOWN-SRC';
  const badSourcePkg = signPackage({ ...validPkg, facts: badSourceFacts });
  const res2 = parseExternalKnowledgePackage(JSON.stringify(badSourcePkg));
  assert.equal(res2.ok, false);
  if (!res2.ok) assert.equal(res2.code, 'SCHEMA_INVALID');

  // Duplicate card ID inside same package
  const dupCardPkg = signPackage({
    ...validPkg,
    cards: [validPkg.cards[0], { ...validPkg.cards[0], back: '重复ID卡' }],
  });
  const dupCardRes = parseExternalKnowledgePackage(JSON.stringify(dupCardPkg));
  assert.equal(dupCardRes.ok, false);
  if (!dupCardRes.ok) {
    assert.equal(dupCardRes.code, 'SCHEMA_INVALID');
    assert.equal(dupCardRes.error.includes('重复'), true);
  }

  // Duplicate fact ID inside same package
  const dupFactPkg = signPackage({
    ...validPkg,
    facts: [validPkg.facts[0], { ...validPkg.facts[0], statement: '重复ID事实' }],
  });
  const dupFactRes = parseExternalKnowledgePackage(JSON.stringify(dupFactPkg));
  assert.equal(dupFactRes.ok, false);
  if (!dupFactRes.ok) {
    assert.equal(dupFactRes.code, 'SCHEMA_INVALID');
    assert.equal(dupFactRes.error.includes('重复'), true);
  }
});

// ============================================================================
// 2. Version monotonicity (V0.2 -> V0.1 rollback forbidden, same-rev conflict vs idempotency)
// ============================================================================

test('forbids V0.1 downgrade after V0.2, rejects same-version content conflict, and allows idempotent re-import', () => {
  const defaults = createDefaultState();
  const t1 = new Date('2026-12-10T08:00:00.000Z');
  const t2 = new Date('2026-12-11T08:00:00.000Z');

  const v1 = makeSignedFixturePackage({
    schema_version: 'knowledge-beta-0.1',
    package_id: 'nurnote-private-beta-20261210-v01',
    date: '2026-12-10',
  });

  const v2Facts = structuredClone(v1.facts);
  v2Facts[0].revision = 2;
  v2Facts[0].statement = '左心衰竭最典型表现为不同程度呼吸困难，最早出现劳力性呼吸困难（v0.2修订）。';
  const v2Cards = structuredClone(v1.cards);
  v2Cards[0].revision = 2;
  v2Cards[0].back = '不同程度呼吸困难；劳力性呼吸困难最早出现，夜间阵发性呼吸困难最具特征。';

  const v2 = makeSignedFixturePackage({
    schema_version: 'knowledge-beta-0.2',
    package_id: 'nurnote-private-beta-20261211-v02',
    date: '2026-12-11',
    facts: v2Facts,
    cards: v2Cards,
  });

  // Import V0.2 directly
  const mV2 = mergeExternalKnowledgePackage(defaults.cards, defaults.externalKnowledge, v2, t1);
  assert.equal(mV2.ok, true);
  if (!mV2.ok) return;

  // Attempt to import V0.1 AFTER V0.2 -> MUST fail with VERSION_DOWNGRADE and ZERO rollback
  const mRollback = mergeExternalKnowledgePackage(
    mV2.nextCards,
    mV2.nextExternalKnowledge,
    v1,
    t2
  );
  assert.equal(mRollback.ok, false);
  if (!mRollback.ok) {
    assert.equal(mRollback.code, 'VERSION_DOWNGRADE');
  }

  // Fact-level downgrade inside a newer package_id (v03) MUST ALSO be rejected
  const v3FactDowngrade = makeSignedFixturePackage({
    schema_version: 'knowledge-beta-0.3',
    package_id: 'nurnote-private-beta-20261212-v03',
    date: '2026-12-12',
    facts: [{ ...v2Facts[0], revision: 1 }, v2Facts[1]],
    cards: v2Cards,
  });
  const mFactDown = mergeExternalKnowledgePackage(
    mV2.nextCards,
    mV2.nextExternalKnowledge,
    v3FactDowngrade,
    t2
  );
  assert.equal(mFactDown.ok, false);
  if (!mFactDown.ok) assert.equal(mFactDown.code, 'VERSION_DOWNGRADE');

  // Card-level downgrade inside a newer package_id (v03) MUST ALSO be rejected
  const v3CardDowngrade = makeSignedFixturePackage({
    schema_version: 'knowledge-beta-0.3',
    package_id: 'nurnote-private-beta-20261212-v03',
    date: '2026-12-12',
    facts: v2Facts,
    cards: [{ ...v2Cards[0], revision: 1 }, v2Cards[1]],
  });
  const mCardDown = mergeExternalKnowledgePackage(
    mV2.nextCards,
    mV2.nextExternalKnowledge,
    v3CardDowngrade,
    t2
  );
  assert.equal(mCardDown.ok, false);
  if (!mCardDown.ok) assert.equal(mCardDown.code, 'VERSION_DOWNGRADE');

  // Same revision (rev 2) with DIFFERENT card content -> MUST fail with SAME_REVISION_CONFLICT
  const v2ConflictCard = makeSignedFixturePackage({
    schema_version: 'knowledge-beta-0.2',
    package_id: 'nurnote-private-beta-20261211-v02',
    date: '2026-12-11',
    facts: v2Facts,
    cards: [{ ...v2Cards[0], back: '同版本号却悄悄修改了答案内容！' }, v2Cards[1]],
  });
  const mCardConflict = mergeExternalKnowledgePackage(
    mV2.nextCards,
    mV2.nextExternalKnowledge,
    v2ConflictCard,
    t2
  );
  assert.equal(mCardConflict.ok, false);
  if (!mCardConflict.ok) assert.equal(mCardConflict.code, 'SAME_REVISION_CONFLICT');

  // Same revision (rev 2) with DIFFERENT fact statement -> MUST fail with SAME_REVISION_CONFLICT
  const v2ConflictFact = makeSignedFixturePackage({
    schema_version: 'knowledge-beta-0.2',
    package_id: 'nurnote-private-beta-20261211-v02',
    date: '2026-12-11',
    facts: [{ ...v2Facts[0], statement: '同版本号却悄悄修改了事实文本！' }, v2Facts[1]],
    cards: v2Cards,
  });
  const mFactConflict = mergeExternalKnowledgePackage(
    mV2.nextCards,
    mV2.nextExternalKnowledge,
    v2ConflictFact,
    t2
  );
  assert.equal(mFactConflict.ok, false);
  if (!mFactConflict.ok) assert.equal(mFactConflict.code, 'SAME_REVISION_CONFLICT');

  // Same revision with IDENTICAL content -> MUST succeed idempotently
  const mIdempotent = mergeExternalKnowledgePackage(
    mV2.nextCards,
    mV2.nextExternalKnowledge,
    v2,
    t2
  );
  assert.equal(mIdempotent.ok, true);
  if (mIdempotent.ok) {
    assert.equal(mIdempotent.summary.idempotent, true);
    assert.equal(mIdempotent.summary.addedCards, 0);
    assert.equal(mIdempotent.summary.updatedCards, 0);
    assert.equal(mIdempotent.summary.unchangedCards, 2);
    assert.equal(mIdempotent.nextCards.length, mV2.nextCards.length);
  }
});

// ============================================================================
// 3. Namespace isolation, built-in/user collision guard & cross-package conflict + atomicity
// ============================================================================

test('enforces ext:: namespace, blocks built-in/user ID collision, blocks cross-package hijacking, and writes zero partial data on failure', () => {
  const defaults = createDefaultState();
  const builtinCardId = defaults.cards[0].id;
  const now = new Date('2026-12-10T08:00:00.000Z');

  // 1. Built-in card ID collision MUST be rejected (even with valid extra new card in same package -> zero partial write)
  const collidingBuiltinPkg = makeSignedFixturePackage({
    facts: [
      makeFixtureFact({ id: 'fact:new-good' }),
      makeFixtureFact({ id: 'fact:collide-builtin' }),
    ],
    cards: [
      makeFixtureCard({ id: 'card-new-good', fact_id: 'fact:new-good' }),
      makeFixtureCard({ id: builtinCardId, fact_id: 'fact:collide-builtin' }),
    ],
  });
  const collisionRes = mergeExternalKnowledgePackage(
    defaults.cards,
    defaults.externalKnowledge,
    collidingBuiltinPkg,
    now
  );
  assert.equal(collisionRes.ok, false);
  if (!collisionRes.ok) {
    assert.equal(collisionRes.code, 'BUILTIN_OR_USER_ID_CONFLICT');
  }
  // Original state arrays untouched (atomic pre-flight)
  assert.equal(defaults.cards.some((c) => c.id.includes('card-new-good')), false);

  // 2. Valid import uses ext:: namespace while preserving built-in cards verbatim
  const seriesAPkg = makeSignedFixturePackage({
    package_id: 'nurnote-private-beta-20261210-v01',
    package_series: 'nurnote-private-beta',
  });
  const mA = mergeExternalKnowledgePackage(
    defaults.cards,
    defaults.externalKnowledge,
    seriesAPkg,
    now
  );
  assert.equal(mA.ok, true);
  if (!mA.ok) return;

  const importedCard = mA.nextCards.find(
    (c) => c.id === makeNamespacedExternalCardId('card-hf-01')
  );
  assert.ok(importedCard);
  assert.equal(importedCard.id.startsWith(EXTERNAL_CARD_ID_PREFIX), true);
  assert.equal(getExternalUpstreamCardId(importedCard), 'card-hf-01');

  // 3. Cross-package series attempting to overwrite existing fact/card ID -> rejected with CROSS_PACKAGE_ID_CONFLICT
  const seriesBPkg = makeSignedFixturePackage({
    package_id: 'unrelated-thirdparty-pack-v01',
    package_series: 'unrelated-thirdparty-pack',
    facts: [
      makeFixtureFact({ id: 'fact:brand-new-b' }),
      makeFixtureFact({ id: 'fact:hf-01', revision: 2, statement: '跨包劫持测试' }),
    ],
    cards: [
      makeFixtureCard({ id: 'card-brand-new-b', fact_id: 'fact:brand-new-b' }),
      makeFixtureCard({ id: 'card-hf-01', fact_id: 'fact:hf-01', revision: 2 }),
    ],
  });
  const crossRes = mergeExternalKnowledgePackage(
    mA.nextCards,
    mA.nextExternalKnowledge,
    seriesBPkg,
    new Date('2026-12-11T08:00:00.000Z')
  );
  assert.equal(crossRes.ok, false);
  if (!crossRes.ok) {
    assert.equal(crossRes.code, 'CROSS_PACKAGE_ID_CONFLICT');
  }
  // Zero partial write: `card-brand-new-b` was NOT added
  assert.equal(
    mA.nextCards.some((c) => c.id === makeNamespacedExternalCardId('card-brand-new-b')),
    false
  );
});

// ============================================================================
// 4. Learning history preservation, substantive answer relearn & revocation lifecycle
// ============================================================================

test('preserves FSRS/stars/pauses/feedback on updates, flags substantive answer changes for relearn, and excludes revoked cards from all study queues', () => {
  const defaults = createDefaultState();
  const t1 = new Date('2026-12-10T08:00:00.000Z');
  const tReview = new Date('2026-12-10T09:00:00.000Z');
  const tUpdate = new Date('2026-12-11T08:00:00.000Z');

  const v1 = makeSignedFixturePackage({
    facts: [
      makeFixtureFact({ id: 'fact:revise-me' }),
      makeFixtureFact({ id: 'fact:revoke-me', candidate_id: 'cand:hf-02' }),
      makeFixtureFact({ id: 'fact:keep-paused', candidate_id: 'cand:hf-03' }),
    ],
    cards: [
      makeFixtureCard({
        id: 'card-revise-me',
        fact_id: 'fact:revise-me',
        back: '成人洋地黄停药脉率阈值为 60 次/分。',
      }),
      makeFixtureCard({
        id: 'card-revoke-me',
        fact_id: 'fact:revoke-me',
        back: '将被上游撤回的旧表述卡片。',
      }),
      makeFixtureCard({
        id: 'card-keep-paused',
        fact_id: 'fact:keep-paused',
        back: '用户手动暂停的卡片。',
      }),
    ],
  });

  const m1 = mergeExternalKnowledgePackage(defaults.cards, defaults.externalKnowledge, v1, t1);
  assert.equal(m1.ok, true);
  if (!m1.ok) return;

  const reviseId = makeNamespacedExternalCardId('card-revise-me');
  const revokeId = makeNamespacedExternalCardId('card-revoke-me');
  const pausedId = makeNamespacedExternalCardId('card-keep-paused');

  // Simulate user mastering card-revise-me (3x Good reviews -> future due & mastered) + starring it,
  // and suspending card-keep-paused + adding a feedback record.
  const progressedCards = m1.nextCards.map((c) => {
    if (c.id === reviseId) {
      let cur = reviewFlashcard(c, 'Good', tReview);
      cur = reviewFlashcard(cur, 'Good', new Date(tReview.getTime() + 86_400_000));
      cur = reviewFlashcard(cur, 'Good', new Date(tReview.getTime() + 4 * 86_400_000));
      return { ...cur, starred: true };
    }
    if (c.id === pausedId) {
      return {
        ...c,
        suspended: true,
        suspendedReason: '疑似知识错误：待确认',
        suspendedAt: tReview.toISOString(),
      };
    }
    return c;
  });

  const masteredBefore = progressedCards.find((c) => c.id === reviseId)!;
  assert.equal(masteredBefore.fsrs.reps, 3);
  assert.equal(isCardDue(masteredBefore, tUpdate), false);

  const fb = createKnowledgeFeedbackRecord({
    card: masteredBefore,
    fact: m1.nextExternalKnowledge.facts['fact:revise-me'],
    category: '疑似知识错误',
    comment: '请补充儿童脉率阈值说明。',
    pauseCard: false,
  });
  assert.equal(fb.ok, true);
  if (!fb.ok) return;

  const storeWithFeedback = {
    ...m1.nextExternalKnowledge,
    feedbacks: [fb.record],
  };

  // Active micro-session currently contains the card about to be revoked
  const activeSession = {
    durationMin: 1 as const,
    cardIds: [revokeId, reviseId],
    completedIds: [],
    requeuedIds: [],
    startedAt: tReview.toISOString(),
  };

  // V0.2: substantively revise card-revise-me answer AND revoke card-revoke-me
  const v2Facts = structuredClone(v1.facts);
  v2Facts[0].revision = 2;
  v2Facts[0].statement = '成人脉率<60次/分、婴幼儿<90次/分应暂停洋地黄给药并通知医生。';
  const v2Cards = structuredClone(v1.cards);
  v2Cards[0].revision = 2;
  v2Cards[0].back = '成人脉率 < 60 次/分（婴幼儿 < 90 次/分）或出现新发心律失常应暂停给药。';

  const v2 = makeSignedFixturePackage({
    schema_version: 'knowledge-beta-0.2',
    package_id: 'nurnote-private-beta-20261211-v02',
    date: '2026-12-11',
    facts: v2Facts,
    cards: v2Cards,
    revocations: [
      {
        target: 'card',
        id: 'card-revoke-me',
        reason: '该表述与新版教材冲突，已撤回',
        superseded_by: 'card-revise-me',
      },
    ],
  });

  const m2 = mergeExternalKnowledgePackage(progressedCards, storeWithFeedback, v2, tUpdate, {
    activeSession,
  });
  assert.equal(m2.ok, true);
  if (!m2.ok) return;

  assert.equal(m2.summary.relearnFlaggedCards, 1);
  assert.equal(m2.summary.revokedCards, 1);

  // 1. Revised card preserves reps/stars/feedback, flags needsRelearn, saves previousBack, and becomes DUE immediately!
  const revisedAfter = m2.nextCards.find((c) => c.id === reviseId)!;
  assert.equal(revisedAfter.fsrs.reps, 3);
  assert.equal(revisedAfter.starred, true);
  assert.equal(revisedAfter.externalMeta?.needsRelearn, true);
  assert.equal(revisedAfter.externalMeta?.previousBack, '成人洋地黄停药脉率阈值为 60 次/分。');
  assert.equal(isCardDue(revisedAfter, tUpdate), true);

  // Mastery calculation MUST NOT treat a needsRelearn card as mastered
  const masteryWithRelearn = computeSubjectMastery([revisedAfter], tUpdate);
  const subStat = masteryWithRelearn.find((s) => s.subject === revisedAfter.subject)!;
  assert.equal(subStat.masteredCards, 0);
  assert.equal(subStat.dueCards, 1);

  // 2. Revoked card MUST NOT enter due queue, timed queue, activeSession, or mastery counts
  const revokedAfter = m2.nextCards.find((c) => c.id === revokeId)!;
  assert.equal(isCardRevoked(revokedAfter), true);
  assert.equal(isCardDue(revokedAfter, tUpdate), false);
  assert.equal(getDueCards(m2.nextCards, tUpdate).some((c) => c.id === revokeId), false);
  assert.equal(buildTimedReviewQueue(m2.nextCards, 5, tUpdate).some((c) => c.id === revokeId), false);
  assert.equal(m2.nextActiveSession?.cardIds.includes(revokeId), false);
  assert.equal(
    computeSubjectMastery([revokedAfter], tUpdate).reduce((s, x) => s + x.totalCards, 0),
    0
  );

  // 3. Manually paused card & feedback records survived update untouched
  const pausedAfter = m2.nextCards.find((c) => c.id === pausedId)!;
  assert.equal(pausedAfter.suspended, true);
  assert.equal(pausedAfter.suspendedReason, '疑似知识错误：待确认');
  assert.equal(m2.nextExternalKnowledge.feedbacks.length, 1);
  assert.equal(m2.nextExternalKnowledge.feedbacks[0].card_id, 'card-revise-me');

  // 4. Migration also strips revoked cards from stale activeSession
  const migrated = migrateStudyState(
    {
      ...defaults,
      cards: m2.nextCards,
      activeSession: {
        durationMin: 1,
        cardIds: [revokeId, reviseId],
        completedIds: [],
        requeuedIds: [],
        startedAt: tUpdate.toISOString(),
      },
    },
    defaults
  );
  assert.equal(migrated.activeSession?.cardIds.includes(revokeId), false);
});

// ============================================================================
// 5. Explicit multi-subject classification vs legacy keyword-inferred classification
// ============================================================================

test('supports explicit multi-subject exam_subjects and clearly labels legacy keyword-inferred subjects', () => {
  const defaults = createDefaultState();
  const now = new Date('2026-12-10T08:00:00.000Z');

  const pkg = makeSignedFixturePackage({
    facts: [
      makeFixtureFact({
        id: 'fact:explicit-multi',
        exam_subjects: ['专业知识', '专业实践能力'],
      }),
      makeFixtureFact({
        id: 'fact:legacy-inferred',
        candidate_path: ['内科护理学', '循环系统', '心力衰竭', '病因'],
      }),
    ],
    cards: [
      makeFixtureCard({
        id: 'card-explicit-multi',
        fact_id: 'fact:explicit-multi',
        exam_subjects: ['专业知识', '专业实践能力'],
      }),
      makeFixtureCard({
        id: 'card-legacy-inferred',
        fact_id: 'fact:legacy-inferred',
      }),
    ],
  });

  const merged = mergeExternalKnowledgePackage(defaults.cards, defaults.externalKnowledge, pkg, now);
  assert.equal(merged.ok, true);
  if (!merged.ok) return;

  const multiCard = merged.nextCards.find(
    (c) => c.id === makeNamespacedExternalCardId('card-explicit-multi')
  )!;
  const legacyCard = merged.nextCards.find(
    (c) => c.id === makeNamespacedExternalCardId('card-legacy-inferred')
  )!;

  assert.equal(multiCard.externalMeta?.subjectClassificationSource, 'explicit');
  assert.deepEqual(multiCard.externalMeta?.examSubjects, ['专业知识', '专业实践能力']);
  assert.equal(legacyCard.externalMeta?.subjectClassificationSource, 'inferred');
  assert.equal(legacyCard.subject, '基础知识');

  // Multi-subject card appears in due queue & mastery for BOTH subjects
  const duePro = getDueCards([multiCard], now, '专业知识');
  const duePrac = getDueCards([multiCard], now, '专业实践能力');
  const dueBasic = getDueCards([multiCard], now, '基础知识');
  assert.equal(duePro.length, 1);
  assert.equal(duePrac.length, 1);
  assert.equal(dueBasic.length, 0);

  const mastery = computeSubjectMastery([multiCard], now);
  assert.equal(mastery.find((s) => s.subject === '专业知识')?.totalCards, 1);
  assert.equal(mastery.find((s) => s.subject === '专业实践能力')?.totalCards, 1);
  assert.equal(mastery.find((s) => s.subject === '基础知识')?.totalCards, 0);
});

// ============================================================================
// 6. Feedback privacy guard, upstream card_id export & LocalStorage reload/quota guard
// ============================================================================

test('feedback enforces PHI guard, exports upstream card_id, and StudyStorageAdapter enforces quota warning/hard-limit rollback', async () => {
  const defaults = createDefaultState();
  const pkg = makeSignedFixturePackage();
  const merged = mergeExternalKnowledgePackage(
    defaults.cards,
    defaults.externalKnowledge,
    pkg,
    new Date('2026-12-10T08:00:00.000Z')
  );
  assert.equal(merged.ok, true);
  if (!merged.ok) return;

  const extCard = merged.nextCards.find((c) => c.source === 'external-pack')!;
  const extFact = merged.nextExternalKnowledge.facts[extCard.externalMeta!.factId];

  // PHI blocked
  const phiRes = createKnowledgeFeedbackRecord({
    card: extCard,
    fact: extFact,
    category: '疑似知识错误',
    comment: '住院号：ZY20261210 手机号 13812345678',
    pauseCard: true,
  });
  assert.equal(phiRes.ok, false);

  // Clean feedback exports upstream unprefixed card_id
  const okFb = createKnowledgeFeedbackRecord({
    card: extCard,
    fact: extFact,
    category: '疑似知识错误',
    comment: '建议核对203护师官方教材表述。',
    pauseCard: true,
  });
  assert.equal(okFb.ok, true);
  if (!okFb.ok) return;
  assert.equal(okFb.record.card_id, 'card-hf-01');
  assert.equal(okFb.record.card_id.startsWith(EXTERNAL_CARD_ID_PREFIX), false);

  const exported = buildFeedbackExportPayload([okFb.record], merged.nextExternalKnowledge);
  assert.equal(exported.total_feedbacks, 1);
  assert.equal(exported.items[0].card_id, 'card-hf-01');

  // LocalStorage persistence & StudyBackupSchema check
  const persisted = {
    ...defaults,
    cards: merged.nextCards,
    externalKnowledge: {
      ...merged.nextExternalKnowledge,
      feedbacks: [okFb.record],
    },
  };
  const storage = createMemoryStorage({ [STORAGE_KEY]: JSON.stringify(persisted) });
  const reloaded = loadPersistedStateSafely(storage, defaults);
  assert.equal(reloaded.corruptBackupRaw, null);
  assert.equal(reloaded.state.cards.length, defaults.cards.length + 2);
  assert.equal(
    StudyBackupSchema.safeParse({
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      data: reloaded.state,
    }).success,
    true
  );

  // StudyStorageAdapter soft warning, hard limit rejection, and rollback on QuotaExceededError
  const memAdapter = createMemoryStorageAdapter();
  const initialSave = memAdapter.saveRaw('{"initial":true}');
  assert.equal(initialSave.ok, true);
  assert.equal(await memAdapter.loadRawAsync?.(), '{"initial":true}');

  // Near soft limit (>= 3 MiB in UTF-16 -> ~1.6M chars) triggers warning
  const warnPayload = 'a'.repeat(Math.ceil(LOCAL_STORAGE_SOFT_LIMIT_BYTES / 2) + 100);
  const warnSave = memAdapter.saveRaw(warnPayload);
  assert.equal(warnSave.ok, true);
  if (warnSave.ok) {
    assert.equal(warnSave.usage.level, 'warning');
  }

  // Over hard limit (> 4.5 MiB) rejected WITHOUT overwriting previous value
  const overHardPayload = 'b'.repeat(Math.ceil(LOCAL_STORAGE_HARD_LIMIT_BYTES / 2) + 100);
  const hardFail = memAdapter.saveRaw(overHardPayload);
  assert.equal(hardFail.ok, false);
  if (!hardFail.ok) {
    assert.equal(hardFail.code, 'STORAGE_QUOTA_EXCEEDED');
  }
  assert.equal(memAdapter.loadRaw(), warnPayload);

  // Underlying setItem QuotaExceededError rolls back cleanly
  const throwingStorage: StorageLike = {
    getItem: () => '{"good":1}',
    setItem: () => {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      throw err;
    },
    removeItem: () => {},
  };
  const throwingAdapter = createStorageAdapter(throwingStorage, { storageKey: STORAGE_KEY });
  const throwRes = throwingAdapter.saveRaw('{"good":2}');
  assert.equal(throwRes.ok, false);
  if (!throwRes.ok) {
    assert.equal(throwRes.code, 'STORAGE_QUOTA_EXCEEDED');
  }
  assert.equal(throwingAdapter.loadRaw(), '{"good":1}');
});

// ============================================================================
// 7. Scale & performance benchmark tests (300 cards & 3,000 cards, isolated synthetic data)
// ============================================================================

test('scale & performance benchmark: 300 and 3,000 isolated synthetic cards verify, merge, index, and measure LocalStorage footprint cleanly', () => {
  const defaults = createDefaultState();
  const now = new Date('2026-12-10T08:00:00.000Z');

  for (const count of [300, 3000]) {
    const syntheticPkg = generateSyntheticScalePackage(count);
    const raw = JSON.stringify(syntheticPkg);
    const utf8Bytes = new TextEncoder().encode(raw).byteLength;

    const tStart = performance.now();
    const parsed = parseExternalKnowledgePackage(raw);
    const tParsed = performance.now();
    assert.equal(parsed.ok, true, `${count}-card synthetic package should parse & verify SHA-256`);
    if (!parsed.ok) return;

    const merged = mergeExternalKnowledgePackage(
      defaults.cards,
      defaults.externalKnowledge,
      parsed.data,
      now,
      { verifiedSha256: parsed.computedSha256 }
    );
    const tMerged = performance.now();
    assert.equal(merged.ok, true);
    if (!merged.ok) return;

    const externalCards = merged.nextCards.filter((c) => c.source === 'external-pack');
    const taxonomy = buildExternalTaxonomy(merged.nextExternalKnowledge.facts, externalCards, now);
    const due = getDueCards(merged.nextCards, now);
    const tIndexed = performance.now();

    assert.equal(externalCards.length, count);
    assert.equal(taxonomy.length, 5);
    assert.ok(due.length >= count);

    const persistedBytesUtf16 = JSON.stringify({
      ...defaults,
      cards: merged.nextCards,
      externalKnowledge: merged.nextExternalKnowledge,
    }).length * 2;

    console.log(
      `[BENCH ${count} cards] inputUTF8=${(utf8Bytes / 1024).toFixed(1)}KB | ` +
        `persistedUTF16=${(persistedBytesUtf16 / 1024 / 1024).toFixed(2)}MB | ` +
        `parse+sha256=${(tParsed - tStart).toFixed(1)}ms | ` +
        `merge=${(tMerged - tParsed).toFixed(1)}ms | ` +
        `taxonomy+fsrs=${(tIndexed - tMerged).toFixed(1)}ms`
    );

    // Performance sanity guard (well within interactive budgets)
    assert.ok(tIndexed - tStart < 5000, `${count}-card pipeline exceeded 5s budget`);

    // 3,000-card persisted state exceeds 4.5 MiB LocalStorage hard cap -> adapter MUST safely guard & warn before overflow
    if (count === 3000 && persistedBytesUtf16 > LOCAL_STORAGE_HARD_LIMIT_BYTES) {
      const adapter = createMemoryStorageAdapter();
      const saveAttempt = adapter.saveRaw(
        JSON.stringify({
          ...defaults,
          cards: merged.nextCards,
          externalKnowledge: merged.nextExternalKnowledge,
        })
      );
      assert.equal(saveAttempt.ok, false);
      if (!saveAttempt.ok) {
        assert.equal(saveAttempt.code, 'STORAGE_QUOTA_EXCEEDED');
      }
    }
  }
});

// ============================================================================
// 8. Round 3 Compatibility: package_family, release_sequence, preview suffixes,
//    fact-metadata vs card-content separation, Zod field preservation & legacy migration
// ============================================================================

test('maps package_family to package_series, respects release_sequence / previous_package_sha256 / preview ordering, and separates fact metadata upgrade from card own-content conflict', () => {
  // 1. package_family & preview suffix series derivation
  assert.equal(
    derivePackageSeries('nurnote-private-beta-20261210-v01'),
    'nurnote-private-beta'
  );
  assert.equal(
    derivePackageSeries('nurnote-private-beta-20261211-v02-preview1', undefined, 'nurnote-private-beta'),
    'nurnote-private-beta'
  );
  assert.equal(
    derivePackageSeries('nurnote-private-beta-20261211-v02-preview1'),
    'nurnote-private-beta'
  );

  // 2. Preview suffix & release_sequence version ordering
  const v1Meta = {
    package_id: 'nurnote-private-beta-20261210-v01',
    schema_version: 'knowledge-beta-0.1',
    date: '2026-12-10',
    package_sha256: '1'.repeat(64),
    verified_sha256: '1'.repeat(64),
  };
  const v2Preview1 = {
    package_id: 'nurnote-private-beta-20261211-v02-preview1',
    schema_version: 'knowledge-beta-0.2',
    date: '2026-12-11',
    release_sequence: 2,
    previous_package_sha256: '1'.repeat(64),
    package_sha256: '2'.repeat(64),
    verified_sha256: '2'.repeat(64),
  };
  const v2Preview2 = {
    package_id: 'nurnote-private-beta-20261212-v02-preview2',
    schema_version: 'knowledge-beta-0.2',
    date: '2026-12-12',
    release_sequence: 3,
    previous_package_sha256: '2'.repeat(64),
    package_sha256: '3'.repeat(64),
    verified_sha256: '3'.repeat(64),
  };
  const v2Stable = {
    package_id: 'nurnote-private-beta-20261215-v02',
    schema_version: 'knowledge-beta-0.2',
    date: '2026-12-15',
    package_sha256: '4'.repeat(64),
  };

  assert.equal(comparePackageVersionOrder(v2Preview1, v1Meta), 1);
  assert.equal(comparePackageVersionOrder(v1Meta, v2Preview1), -1);
  assert.equal(comparePackageVersionOrder(v2Preview2, v2Preview1), 1);
  assert.equal(comparePackageVersionOrder(v2Preview1, v2Preview2), -1);
  assert.equal(comparePackageVersionOrder(v2Stable, v2Preview2), 1);

  // 3. Fact revision increment with syllabus metadata upgrade while card.revision & Q&A stay unchanged
  //    MUST succeed without false SAME_REVISION_CONFLICT and without false needsRelearn!
  const defaults = createDefaultState();
  const t1 = new Date('2026-12-10T08:00:00.000Z');
  const t2 = new Date('2026-12-11T08:00:00.000Z');

  const pkgV1 = makeSignedFixturePackage({
    schema_version: 'knowledge-beta-0.1',
    package_id: 'nurnote-private-beta-20261210-v01',
    date: '2026-12-10',
  });
  const m1 = mergeExternalKnowledgePackage(defaults.cards, defaults.externalKnowledge, pkgV1, t1);
  assert.equal(m1.ok, true);
  if (!m1.ok) return;

  const card1AfterV1 = m1.nextCards.find((c) => c.id === makeNamespacedExternalCardId('card-hf-01'))!;
  assert.equal(card1AfterV1.externalMeta?.subjectClassificationSource, 'inferred');

  const upgradedFacts = pkgV1.facts.map((f, idx) => ({
    ...f,
    revision: f.revision + 1,
    source_revision: 2,
    subject: (idx === 0 ? '基础知识' : '专业实践能力') as NursingSubject,
    subject_code: idx === 0 ? '①' : '④',
    exam_subjects: [(idx === 0 ? '基础知识' : '专业实践能力') as NursingSubject],
    syllabus_evidence: {
      mapping_status: 'extracted_syllabus_candidate_pending_exam_review',
      page: 18 + idx,
      row_id: `203-p${18 + idx}-t1-r06`,
      subject_anchor_row: `203-p${18 + idx}-t1-r06`,
    },
  }));

  const pkgV2Raw = signPackage({
    ...pkgV1,
    schema_version: 'knowledge-beta-0.2',
    package_id: 'nurnote-private-beta-20261211-v02-preview1',
    package_family: 'nurnote-private-beta',
    release_sequence: 2,
    previous_package_sha256: pkgV1.package_sha256,
    snapshot_kind: 'cumulative_additive',
    revision_policy: {
      canonical_sha256: 'UTF-8, recursively sorted keys, compact JSON, exclude top-level package_sha256',
      fact_revision: 'prior facts incremented for syllabus metadata only; card revisions and Q&A unchanged',
      missing_ids: 'not withdrawal',
    },
    date: '2026-12-11',
    counts: {
      facts: 2,
      cards: 2,
      distinct_candidate_ids: 2,
      by_section: { 内科护理学: 2 },
      by_subject: { 基础知识: 1, 专业实践能力: 1 },
    },
    facts: upgradedFacts,
    // Keep cards at exact same revision=1 and identical front/back!
    cards: pkgV1.cards,
  });

  // Verify Zod parsing preserves ALL new fields without stripping
  const parsedV2 = parseExternalKnowledgePackage(JSON.stringify(pkgV2Raw));
  assert.equal(parsedV2.ok, true);
  if (!parsedV2.ok) return;
  assert.equal(parsedV2.data.package_family, 'nurnote-private-beta');
  assert.equal(parsedV2.data.release_sequence, 2);
  assert.equal(parsedV2.data.previous_package_sha256, pkgV1.package_sha256);
  assert.equal(parsedV2.data.snapshot_kind, 'cumulative_additive');
  assert.equal(parsedV2.data.facts[0].subject, '基础知识');
  assert.equal(parsedV2.data.facts[0].subject_code, '①');
  assert.equal(parsedV2.data.facts[0].source_revision, 2);
  assert.equal(parsedV2.data.facts[0].syllabus_evidence?.row_id, '203-p18-t1-r06');

  const m2 = mergeExternalKnowledgePackage(
    m1.nextCards,
    m1.nextExternalKnowledge,
    parsedV2.data,
    t2,
    { verifiedSha256: parsedV2.computedSha256 }
  );
  assert.equal(m2.ok, true, 'fact metadata upgrade with unchanged card Q&A must not trigger SAME_REVISION_CONFLICT');
  if (!m2.ok) return;
  assert.equal(m2.summary.updatedCards, 2);
  assert.equal(m2.summary.relearnFlaggedCards, 0);

  const card1AfterV2 = m2.nextCards.find((c) => c.id === makeNamespacedExternalCardId('card-hf-01'))!;
  assert.equal(card1AfterV2.subject, '基础知识');
  assert.equal(card1AfterV2.externalMeta?.subjectClassificationSource, 'explicit');
  assert.equal(card1AfterV2.externalMeta?.subjectCode, '①');
  assert.equal(card1AfterV2.externalMeta?.sourceRevision, 2);
  assert.equal(card1AfterV2.externalMeta?.syllabusEvidence?.page, 18);
  assert.equal(card1AfterV2.externalMeta?.needsRelearn, undefined);

  // Mutating card back at same card.revision MUST STILL fail with SAME_REVISION_CONFLICT
  const tamperedSameCardRev = signPackage({
    ...pkgV2Raw,
    cards: [{ ...pkgV1.cards[0], back: '未递增 card revision 却改动答案' }, pkgV1.cards[1]],
  });
  const mTampered = mergeExternalKnowledgePackage(
    m2.nextCards,
    m2.nextExternalKnowledge,
    tamperedSameCardRev as ExternalKnowledgePackageInput,
    t2
  );
  assert.equal(mTampered.ok, false);
  if (!mTampered.ok) {
    assert.equal(mTampered.code, 'SAME_REVISION_CONFLICT');
  }
});

test('migrates legacy non-namespaced external cards to ext:: namespace while preserving FSRS, stars, pauses, activeSession, and feedback with zero duplicates', () => {
  const defaults = createDefaultState();
  const t1 = new Date('2026-12-10T08:00:00.000Z');
  const t2 = new Date('2026-12-11T08:00:00.000Z');
  const pkgV1 = makeSignedFixturePackage();
  const m1 = mergeExternalKnowledgePackage(defaults.cards, defaults.externalKnowledge, pkgV1, t1);
  assert.equal(m1.ok, true);
  if (!m1.ok) return;

  // Simulate legacy V1 persisted state where external cards did NOT have `ext::` prefix
  const legacyCards = m1.nextCards.map((card) => {
    if (card.source !== 'external-pack') return card;
    const rawId = getExternalUpstreamCardId(card);
    if (rawId === 'card-hf-01') {
      const reviewed = reviewFlashcard(card, 'Good', t1);
      return {
        ...reviewed,
        id: rawId, // Legacy unprefixed ID
        starred: true,
        externalMeta: reviewed.externalMeta
          ? { ...reviewed.externalMeta, externalCardId: undefined, packageSeries: undefined }
          : undefined,
      };
    }
    return {
      ...card,
      id: rawId, // Legacy unprefixed ID
      suspended: true,
      suspendedReason: '旧版暂停卡片',
      suspendedAt: t1.toISOString(),
      externalMeta: card.externalMeta
        ? { ...card.externalMeta, externalCardId: undefined, packageSeries: undefined }
        : undefined,
    };
  });

  const legacyFeedback = {
    id: 'fb-legacy-1',
    card_id: 'card-hf-01',
    fact_id: 'fact:hf-01',
    package_id: pkgV1.package_id,
    schema_version: pkgV1.schema_version,
    revision: 1,
    origin_record_sha256: pkgV1.facts[0].origin_record_sha256,
    category: '表述不清',
    comment: '旧版反馈记录',
    card_paused: false,
    original_summary: {
      front: pkgV1.cards[0].front,
      back: pkgV1.cards[0].back,
      subject: '专业知识' as NursingSubject,
      chapter: '内科护理学 · 心力衰竭',
    },
    created_at: t1.toISOString(),
  };

  const legacyState = {
    ...defaults,
    seededVersion: 5,
    cards: legacyCards,
    activeSession: {
      durationMin: 1 as const,
      cardIds: ['card-hf-01'],
      completedIds: [],
      requeuedIds: [],
      startedAt: t1.toISOString(),
    },
    externalKnowledge: {
      ...m1.nextExternalKnowledge,
      feedbacks: [legacyFeedback],
    },
  };

  // 1. migrateStudyState normalizes legacy cards to `ext::`, remaps activeSession, preserves FSRS/stars/pauses/feedback
  const migrated = migrateStudyState(legacyState, defaults);
  const extCardsAfterMigrate = migrated.cards.filter((c) => c.source === 'external-pack');
  assert.equal(extCardsAfterMigrate.length, 2);
  assert.ok(extCardsAfterMigrate.every((c) => c.id.startsWith(EXTERNAL_CARD_ID_PREFIX)));

  const migratedCard1 = extCardsAfterMigrate.find((c) => c.id === 'ext::card-hf-01')!;
  const migratedCard2 = extCardsAfterMigrate.find((c) => c.id === 'ext::card-hf-02')!;
  assert.equal(migratedCard1.fsrs.reps, 1);
  assert.equal(migratedCard1.starred, true);
  assert.equal(migratedCard2.suspended, true);
  assert.equal(migratedCard2.suspendedReason, '旧版暂停卡片');
  assert.deepEqual(migrated.activeSession?.cardIds, ['ext::card-hf-01']);
  assert.equal(migrated.externalKnowledge?.feedbacks.length, 1);

  // 2. Subsequent V0.2 upgrade merges cleanly with ZERO duplicates and retains all migrated history
  const v2Facts = pkgV1.facts.map((f) => ({ ...f, revision: 2, exam_subjects: ['基础知识' as NursingSubject] }));
  const pkgV2 = makeSignedFixturePackage({
    schema_version: 'knowledge-beta-0.2',
    package_id: 'nurnote-private-beta-20261211-v02-preview1',
    package_family: 'nurnote-private-beta',
    release_sequence: 2,
    previous_package_sha256: pkgV1.package_sha256,
    date: '2026-12-11',
    facts: v2Facts,
    cards: pkgV1.cards,
  });
  const m2 = mergeExternalKnowledgePackage(migrated.cards, migrated.externalKnowledge, pkgV2, t2, {
    activeSession: migrated.activeSession,
  });
  assert.equal(m2.ok, true);
  if (!m2.ok) return;
  const extAfterV2 = m2.nextCards.filter((c) => c.source === 'external-pack');
  assert.equal(extAfterV2.length, 2);
  assert.equal(extAfterV2.find((c) => c.id === 'ext::card-hf-01')?.fsrs.reps, 1);
  assert.equal(extAfterV2.find((c) => c.id === 'ext::card-hf-01')?.starred, true);
  assert.equal(extAfterV2.find((c) => c.id === 'ext::card-hf-02')?.suspended, true);
});

// ============================================================================
// 9. Conditional verification against REAL local private V0.1 (50) & V0.2-preview1 (160)
//    (Local-only acceptance; cleanly skipped in public CI where private packs are excluded)
// ============================================================================

test('verifies real local private beta-0.1 pack (50 facts / 50 cards / 27 candidates / 4 sources) when present locally', (t) => {
  if (!fs.existsSync(LOCAL_PRIVATE_BETA_V01_PATH)) {
    t.skip('Private beta-0.1 pack is intentionally separated from public repository');
    return;
  }

  const raw = fs.readFileSync(LOCAL_PRIVATE_BETA_V01_PATH, 'utf8');
  const parsed = parseExternalKnowledgePackage(raw);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  assert.equal(parsed.data.schema_version, 'knowledge-beta-0.1');
  assert.equal(parsed.data.package_id, 'nurnote-private-beta-20261210-v01');
  assert.equal(parsed.data.production_release_status, 'blocked');
  assert.equal(parsed.data.facts.length, 50);
  assert.equal(parsed.data.cards.length, 50);
  assert.equal(Object.keys(parsed.data.sources).length, 4);

  const defaults = createDefaultState();
  const now = new Date('2026-12-10T08:00:00.000Z');
  const merged = mergeExternalKnowledgePackage(
    defaults.cards,
    defaults.externalKnowledge,
    parsed.data,
    now,
    { verifiedSha256: parsed.computedSha256 }
  );
  assert.equal(merged.ok, true);
  if (!merged.ok) return;

  const extCards = merged.nextCards.filter((c) => c.source === 'external-pack');
  assert.equal(extCards.length, 50);
  assert.ok(extCards.every((c) => c.id.startsWith(EXTERNAL_CARD_ID_PREFIX)));
  assert.ok(extCards.every((c) => c.externalMeta?.subjectClassificationSource === 'inferred'));

  const taxonomy = buildExternalTaxonomy(merged.nextExternalKnowledge.facts, extCards, now);
  const bySection = Object.fromEntries(taxonomy.map((s) => [s.section, s.factCount]));
  assert.deepEqual(bySection, {
    内科护理学: 28,
    妇产科护理学: 9,
    儿科护理学: 6,
    外科护理学: 5,
    基础护理学: 2,
  });

  const related = getRelatedExternalKnowledge(
    'fact:hf-draft-ischemia',
    merged.nextExternalKnowledge.facts,
    extCards
  );
  assert.ok(related.sameCandidate.length >= 2);
});

test('REAL acceptance: V0.1 (50) -> study/star/pause/feedback -> upgrade V0.2-preview1 (160) -> subject counts 58/23/71/8 -> idempotent re-import -> V0.1 downgrade blocked -> backup/restore', (t) => {
  if (
    !fs.existsSync(LOCAL_PRIVATE_BETA_V01_PATH) ||
    !fs.existsSync(LOCAL_PRIVATE_BETA_V02_PREVIEW1_PATH)
  ) {
    t.skip('Private beta V0.1 / V0.2-preview1 packs are intentionally separated from public repository');
    return;
  }

  const rawV1 = fs.readFileSync(LOCAL_PRIVATE_BETA_V01_PATH, 'utf8');
  const rawV2 = fs.readFileSync(LOCAL_PRIVATE_BETA_V02_PREVIEW1_PATH, 'utf8');

  const parsedV1 = parseExternalKnowledgePackage(rawV1);
  const parsedV2 = parseExternalKnowledgePackage(rawV2);
  assert.equal(parsedV1.ok, true, 'V0.1 SHA-256 & schema must verify');
  assert.equal(parsedV2.ok, true, 'V0.2-preview1 SHA-256 & schema must verify');
  if (!parsedV1.ok || !parsedV2.ok) return;

  assert.equal(parsedV2.data.package_family, 'nurnote-private-beta');
  assert.equal(parsedV2.data.release_sequence, 2);
  assert.equal(parsedV2.data.previous_package_sha256, parsedV1.computedSha256);

  const defaults = createDefaultState();
  const t1 = new Date('2026-12-10T08:00:00.000Z');
  const tStudy = new Date('2026-12-10T09:00:00.000Z');
  const t2 = new Date('2026-12-11T08:00:00.000Z');

  // 1. Import V0.1 (50 cards)
  const m1 = mergeExternalKnowledgePackage(
    defaults.cards,
    defaults.externalKnowledge,
    parsedV1.data,
    t1,
    { verifiedSha256: parsedV1.computedSha256 }
  );
  assert.equal(m1.ok, true);
  if (!m1.ok) return;
  assert.equal(m1.summary.addedCards, 50);

  // 2. Simulate user actions on V0.1 cards: FSRS review, star, pause, and feedback
  const studiedId = makeNamespacedExternalCardId('hf-card-ischemia');
  const starredId = makeNamespacedExternalCardId(parsedV1.data.cards[1].id);
  const pausedId = makeNamespacedExternalCardId(parsedV1.data.cards[2].id);

  const progressedCards = m1.nextCards.map((c) => {
    if (c.id === studiedId) {
      return reviewFlashcard(c, 'Good', tStudy);
    }
    if (c.id === starredId) {
      return { ...c, starred: true };
    }
    if (c.id === pausedId) {
      return {
        ...c,
        suspended: true,
        suspendedReason: '实测暂停核对',
        suspendedAt: tStudy.toISOString(),
      };
    }
    return c;
  });

  const studiedCardBefore = progressedCards.find((c) => c.id === studiedId)!;
  const fbRes = createKnowledgeFeedbackRecord(
    {
      card: studiedCardBefore,
      fact: m1.nextExternalKnowledge.facts[studiedCardBefore.externalMeta!.factId],
      category: '表述不清',
      comment: '真实 50->160 验收反馈记录',
      pauseCard: false,
    },
    tStudy
  );
  assert.equal(fbRes.ok, true);
  if (!fbRes.ok) return;

  const storeAfterV1 = {
    ...m1.nextExternalKnowledge,
    feedbacks: [fbRes.record],
  };

  // 3. Upgrade to V0.2-preview1 (160 cards)
  const m2 = mergeExternalKnowledgePackage(
    progressedCards,
    storeAfterV1,
    parsedV2.data,
    t2,
    { verifiedSha256: parsedV2.computedSha256 }
  );
  assert.equal(m2.ok, true, `Upgrade 50->160 must succeed, got: ${m2.ok ? '' : m2.error}`);
  if (!m2.ok) return;

  assert.equal(m2.summary.packageSeries, 'nurnote-private-beta');
  assert.equal(m2.summary.addedCards, 110);
  assert.equal(m2.summary.updatedCards, 50);
  assert.equal(m2.summary.relearnFlaggedCards, 0);

  const extCards160 = m2.nextCards.filter((c) => c.source === 'external-pack');
  assert.equal(extCards160.length, 160);
  assert.equal(new Set(extCards160.map((c) => c.id)).size, 160, 'zero duplicate card IDs');

  // Verify original 50 cards preserved FSRS, star, pause & feedback
  const studiedAfter = extCards160.find((c) => c.id === studiedId)!;
  const starredAfter = extCards160.find((c) => c.id === starredId)!;
  const pausedAfter = extCards160.find((c) => c.id === pausedId)!;
  assert.equal(studiedAfter.fsrs.reps, 1);
  assert.equal(studiedAfter.fsrs.last_review, tStudy.toISOString());
  assert.equal(starredAfter.starred, true);
  assert.equal(pausedAfter.suspended, true);
  assert.equal(pausedAfter.suspendedReason, '实测暂停核对');
  assert.equal(m2.nextExternalKnowledge.feedbacks.length, 1);

  // Verify ALL 160 cards have explicit subjects matching 58 / 23 / 71 / 8
  assert.ok(extCards160.every((c) => c.externalMeta?.subjectClassificationSource === 'explicit'));
  const subjectCounts: Record<NursingSubject, number> = {
    基础知识: 0,
    相关专业知识: 0,
    专业知识: 0,
    专业实践能力: 0,
  };
  for (const c of extCards160) {
    subjectCounts[c.subject] += 1;
  }
  assert.deepEqual(subjectCounts, {
    基础知识: 58,
    相关专业知识: 23,
    专业知识: 71,
    专业实践能力: 8,
  });

  // Verify preserved upstream metadata on facts & package
  const sampleFact = m2.nextExternalKnowledge.facts['fact:hf-draft-ischemia'];
  assert.equal(sampleFact.subject, '基础知识');
  assert.equal(sampleFact.subject_code, '①');
  assert.equal(sampleFact.source_revision, 1);
  assert.equal(sampleFact.syllabus_evidence?.row_id, '203-p18-t1-r06');
  assert.equal(m2.nextExternalKnowledge.packages[0].release_sequence, 2);
  assert.equal(m2.nextExternalKnowledge.packages[0].package_family, 'nurnote-private-beta');

  // 4. Re-importing V0.2-preview1 (160) MUST be idempotent
  const mIdem = mergeExternalKnowledgePackage(
    m2.nextCards,
    m2.nextExternalKnowledge,
    parsedV2.data,
    new Date('2026-12-11T10:00:00.000Z'),
    { verifiedSha256: parsedV2.computedSha256 }
  );
  assert.equal(mIdem.ok, true);
  if (mIdem.ok) {
    assert.equal(mIdem.summary.idempotent, true);
    assert.equal(mIdem.summary.addedCards, 0);
    assert.equal(mIdem.summary.updatedCards, 0);
    assert.equal(mIdem.summary.unchangedCards, 160);
    assert.equal(mIdem.nextCards.filter((c) => c.source === 'external-pack').length, 160);
  }

  // 5. Importing old V0.1 (50) AFTER V0.2-preview1 (160) MUST be rejected with VERSION_DOWNGRADE
  const mDowngrade = mergeExternalKnowledgePackage(
    m2.nextCards,
    m2.nextExternalKnowledge,
    parsedV1.data,
    new Date('2026-12-11T11:00:00.000Z'),
    { verifiedSha256: parsedV1.computedSha256 }
  );
  assert.equal(mDowngrade.ok, false);
  if (!mDowngrade.ok) {
    assert.equal(mDowngrade.code, 'VERSION_DOWNGRADE');
  }

  // 6. Backup & restore round-trip preserves all 160 cards, metadata, and history
  const backupObj = {
    schemaVersion: 3,
    exportedAt: t2.toISOString(),
    data: {
      ...defaults,
      cards: m2.nextCards,
      externalKnowledge: m2.nextExternalKnowledge,
    },
  };
  const backupParsed = StudyBackupSchema.safeParse(backupObj);
  assert.equal(backupParsed.success, true);
  if (backupParsed.success) {
    const restored = migrateStudyState(
      backupParsed.data.data as unknown as Partial<PersistedState>,
      defaults
    );
    assert.equal(restored.cards.filter((c) => c.source === 'external-pack').length, 160);
    assert.equal(restored.externalKnowledge?.facts['fact:hf-draft-ischemia']?.subject_code, '①');
    assert.equal(restored.cards.find((c) => c.id === studiedId)?.fsrs.reps, 1);
  }
});

