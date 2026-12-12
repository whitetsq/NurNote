import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createDefaultState } from '../hooks/useStudyStore';
import { readTrialPack } from '../../scripts/private-pack';
import { StudyBackupSchema, PersistedStateSchema } from '../schemas/aiSchemas';
import { applyBundledKnowledgePackage } from './bundledKnowledge';
import { computeExternalPackageSha256 } from './canonicalSha256';
import { createKnowledgeFeedbackRecord } from './externalKnowledge';
import { buildTimedReviewQueue } from './knowledgeSearch';
import { canAutoReview, reviewFlashcard } from './fsrsEngine';
import { migrateStudyState } from './studyMigration';

const LOCAL_PRIVATE_BETA_V01_PATH = path.resolve(
  process.cwd(),
  '.private-packs/nurnote-knowledge-beta-0.1.json'
);
const LOCAL_PRIVATE_BETA_V02_PREVIEW1_PATH = path.resolve(
  process.cwd(),
  '.private-packs/nurnote-knowledge-beta-0.2-preview1.json'
);

function signPackage<T extends Record<string, unknown>>(pkg: T): T & { package_sha256: string } {
  const copy = structuredClone(pkg);
  delete (copy as Record<string, unknown>).package_sha256;
  const sha = computeExternalPackageSha256(copy);
  return { ...copy, package_sha256: sha };
}

test('built-in bootstrap: public build (null pack) is a clean no-op', () => {
  const base = createDefaultState();
  const res = applyBundledKnowledgePackage(base, null);
  assert.equal(res.status, 'none');
  assert.equal(res.changed, false);
  assert.equal(res.nextState, base);
  assert.equal(res.nextState.cards.length, base.cards.length);
});

if (process.env.NURNOTE_PRIVATE_TEST === '1') test('built-in bootstrap: first launch auto-initializes real 160-card pack and second launch is idempotent', () => {
  assert.equal(
    fs.existsSync(LOCAL_PRIVATE_BETA_V02_PREVIEW1_PATH),
    true,
    'Private 160-card pack must exist in .private-packs/ for built-in verification'
  );
  const rawV02 = fs.readFileSync(LOCAL_PRIVATE_BETA_V02_PREVIEW1_PATH, 'utf8');
  const base = createDefaultState();
  const baseCount = base.cards.length;

  const firstLaunch = applyBundledKnowledgePackage(base, rawV02, new Date('2026-12-12T08:00:00Z'));
  assert.equal(firstLaunch.status, 'initialized');
  assert.equal(firstLaunch.changed, true);
  assert.equal(firstLaunch.nextState.cards.length, baseCount + 160);

  const ext = firstLaunch.nextState.externalKnowledge;
  assert.ok(ext);
  assert.equal(ext.packages.length, 1);
  assert.equal(ext.packages[0].installedFrom, 'bundled');
  assert.equal(ext.packages[0].package_id, 'nurnote-private-beta-20261211-v02-preview1');
  assert.equal(typeof ext.packages[0].verified_sha256, 'string');
  assert.equal(ext.packages[0].verified_sha256?.length, 64);

  // Verify exact 4-subject counts across the 160 built-in cards
  const extCards = firstLaunch.nextState.cards.filter((c) => Boolean(c.externalMeta));
  assert.equal(extCards.length, 160);
  const subjectCounts = extCards.reduce<Record<string, number>>((acc, c) => {
    acc[c.subject] = (acc[c.subject] ?? 0) + 1;
    return acc;
  }, {});
  assert.deepEqual(subjectCounts, {
    基础知识: 58,
    相关专业知识: 23,
    专业知识: 71,
    专业实践能力: 8,
  });

  // Second launch with same bundled pack must be idempotent
  const secondLaunch = applyBundledKnowledgePackage(
    firstLaunch.nextState,
    rawV02,
    new Date('2026-12-12T09:00:00Z')
  );
  assert.equal(secondLaunch.status, 'up-to-date');
  assert.equal(secondLaunch.changed, false);
  assert.equal(secondLaunch.nextState.cards.length, baseCount + 160);
});

if (process.env.NURNOTE_PRIVATE_TEST === '1') test('built-in bootstrap: upgrading built-in 50 -> 160 -> 200 + backup preserves user FSRS history, stars, pauses, and feedback', () => {
  assert.equal(fs.existsSync(LOCAL_PRIVATE_BETA_V01_PATH), true);
  assert.equal(fs.existsSync(LOCAL_PRIVATE_BETA_V02_PREVIEW1_PATH), true);

  const rawV01 = fs.readFileSync(LOCAL_PRIVATE_BETA_V01_PATH, 'utf8');
  const rawV02 = fs.readFileSync(LOCAL_PRIVATE_BETA_V02_PREVIEW1_PATH, 'utf8');

  const base = createDefaultState();
  const baseCount = base.cards.length;
  const v01Boot = applyBundledKnowledgePackage(base, rawV01, new Date('2026-12-10T08:00:00Z'));
  assert.equal(v01Boot.status, 'initialized');
  assert.equal(v01Boot.nextState.cards.length, baseCount + 50);

  // Simulate real learner activity: review card 0, star card 1, pause + report feedback on card 2
  const extCards = v01Boot.nextState.cards.filter((c) => Boolean(c.externalMeta));
  assert.equal(extCards.length, 50);
  const reviewedId = extCards[0].id;
  const starredId = extCards[1].id;
  const pausedId = extCards[2].id;

  const studiedState = structuredClone(v01Boot.nextState);
  studiedState.cards = studiedState.cards.map((card) => {
    if (card.id === reviewedId) {
      return reviewFlashcard(card, 'Good', new Date('2026-12-10T10:00:00Z'));
    }
    if (card.id === starredId) {
      return { ...card, starred: true };
    }
    if (card.id === pausedId) {
      return { ...card, suspended: true, suspendedReason: '疑似知识点有误' };
    }
    return card;
  });

  const pausedCard = studiedState.cards.find((c) => c.id === pausedId)!;
  const pausedFact = studiedState.externalKnowledge!.facts[pausedCard.externalMeta!.factId];
  const fbRes = createKnowledgeFeedbackRecord(
    {
      card: pausedCard,
      fact: pausedFact,
      category: 'suspected_medical_error',
      comment: '数字范围待确认',
      pauseCard: true,
    },
    new Date('2026-12-10T10:05:00Z')
  );
  if (!fbRes.ok) {
    assert.fail(fbRes.error);
  }
  const fb = fbRes.record;
  studiedState.externalKnowledge!.feedbacks = [fb];

  // Now simulate app update bundling V0.2-preview1
  const v02Upgrade = applyBundledKnowledgePackage(
    studiedState,
    rawV02,
    new Date('2026-12-12T08:00:00Z')
  );
  assert.equal(v02Upgrade.status, 'upgraded');
  assert.equal(v02Upgrade.changed, true);
  assert.equal(v02Upgrade.nextState.cards.length, baseCount + 160);
  assert.equal(v02Upgrade.summary?.addedCards, 110);

  // Verify learner state survived intact
  const afterReviewed = v02Upgrade.nextState.cards.find((c) => c.id === reviewedId)!;
  const afterStarred = v02Upgrade.nextState.cards.find((c) => c.id === starredId)!;
  const afterPaused = v02Upgrade.nextState.cards.find((c) => c.id === pausedId)!;

  assert.equal(afterReviewed.fsrs.reps, 1);
  assert.equal(afterStarred.starred, true);
  assert.equal(afterPaused.suspended, true);
  assert.equal(v02Upgrade.nextState.externalKnowledge!.feedbacks.length, 1);
  assert.equal(v02Upgrade.nextState.externalKnowledge!.feedbacks[0].id, fb.id);

  const raw200 = readTrialPack().raw;
  const fresh = applyBundledKnowledgePackage(base, raw200);
  assert.equal(fresh.status, 'initialized', fresh.error);
  const upgrade = applyBundledKnowledgePackage(v02Upgrade.nextState, raw200);
  assert.equal(upgrade.status, 'upgraded', upgrade.error);
  assert.equal(upgrade.summary?.addedCards, 40);
  const backup = StudyBackupSchema.parse({
    schemaVersion: 3, exportedAt: new Date().toISOString(), data: JSON.parse(JSON.stringify(upgrade.nextState)),
  });
  const restored = migrateStudyState(backup.data as unknown as Partial<typeof base>, base);
  for (const state of [fresh.nextState, upgrade.nextState, restored]) {
    const cards = state.cards.filter(c => c.source === 'external-pack');
    assert.equal(cards.length, 200);
    assert.equal(cards.filter(c => !c.suspended && !canAutoReview(c)).length, 5);
    const short = buildTimedReviewQueue(cards, 1);
    assert.equal(new Set(short.map(c => c.externalMeta?.candidateId)).size, 3);
    assert.ok(short.every(canAutoReview));
    assert.equal(new Set(cards.map(c => c.externalMeta?.candidateId)).size, 75);
    assert.deepEqual(['基础知识', '相关专业知识', '专业知识', '专业实践能力'].map(
      subject => cards.filter(c => c.subject === subject).length), [80, 23, 71, 26]);
    assert.equal(applyBundledKnowledgePackage(state, raw200).status, 'up-to-date');
  }
  assert.deepEqual(restored.cards.find(c => c.id === reviewedId)?.fsrs, afterReviewed.fsrs);
  assert.equal(restored.cards.find(c => c.id === starredId)?.starred, true);
  assert.equal(restored.cards.find(c => c.id === pausedId)?.suspended, true);
  assert.equal(restored.externalKnowledge?.feedbacks[0].id, fb.id);

  // Also verify older bundled pack (V0.1) will never downgrade an installed V0.2-preview1
  const downgradeAttempt = applyBundledKnowledgePackage(
    v02Upgrade.nextState,
    rawV01,
    new Date('2026-12-13T08:00:00Z')
  );
  assert.equal(downgradeAttempt.status, 'newer-installed');
  assert.equal(downgradeAttempt.changed, false);
  assert.equal(downgradeAttempt.nextState.cards.length, baseCount + 160);
});

function fixture() {
  return {
    schema_version: 'nurnote.knowledge.package.v1',
    package_id: 'nurnote-private-beta-20261220-v03-preview1',
    package_family: 'nurnote-private-beta',
    release_sequence: 3,
    date: '2026-12-20',
    language: 'zh-CN',
    target_exam: '护师职称考试（初级护师）',
    purpose: 'private_beta_study',
    notice: '私有试学版，待审核，不用于临床决策。',
    production_release_status: 'blocked',
    counts: {
      facts: 1,
      cards: 1,
      distinct_candidate_ids: 1,
      syllabus_nodes: 2,
      questions: 1,
      cases: 1,
    },
    sources: {
      'SRC-FUTURE-1': {
        title: '内科护理学（第7版）',
        attribution: '教学参考来源',
        reuse_status: 'private_beta_only',
      },
    },
    facts: [
      {
        id: 'fact:future-01',
        candidate_id: 'cand:future-01',
        candidate_path: ['内科护理学', '循环系统疾病病人的护理', '心力衰竭', '用药护理'],
        requirement: '掌握',
        exam_subjects: ['专业知识'],
        statement: '应用洋地黄类药物前应测量心率，成人心率低于60次/分应暂停给药并报告医师。',
        evidence_refs: [
          {
            id: 'ev:future-01',
            source: 'SRC-FUTURE-1',
            locator: '第2章 循环系统',
            pages: [28],
            body_sha256: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
          },
        ],
        review_status: 'pending_medical_review',
        exam_alignment: 'candidate_draft_unverified',
        distribution: 'private_beta_only',
        production_release_status: 'blocked',
        revision: 1,
        origin_record_sha256: 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      },
    ],
    cards: [
      {
        id: 'card:future-01',
        fact_id: 'fact:future-01',
        type: 'basic',
        front: '成人使用洋地黄类药物前，心率低于多少次/分应暂停给药？',
        back: '低于 60 次/分应暂停给药并报告医师。',
        exam_subjects: ['专业知识'],
        revision: 1,
      },
    ],
    syllabus_nodes: [
      {
        id: 'syl:internal',
        title: '内科护理学',
        level: 'discipline',
        order: 1,
        exam_subjects: ['专业知识', '基础知识'],
      },
      {
        id: 'syl:internal-hf',
        parent_id: 'syl:internal',
        title: '心力衰竭病人的护理',
        level: 'chapter',
        order: 2,
        requirement: '掌握',
        exam_subjects: ['专业知识'],
      },
    ],
    questions: [
      {
        id: 'mcq:future-01',
        fact_id: 'fact:future-01',
        candidate_id: 'cand:future-01',
        question_type: 'A1',
        stem: '护士在为慢性心力衰竭患者发药前测得心率54次/分，首选处理措施是？',
        options: [
          '减半剂量继续服用',
          '暂停给药并报告医师',
          '饭后立即服用',
          '加服利尿剂',
        ],
        correct_index: 1,
        correct_answer: 'B',
        explanation: '成人心率低于60次/分提示可能存在洋地黄中毒或心动过缓，应暂停给药并报告医师。',
        exam_subjects: ['专业知识'],
        revision: 1,
        review_status: 'pending_medical_review',
        production_release_status: 'blocked',
      },
    ],
    cases: [
      {
        id: 'case:future-01',
        candidate_id: 'cand:future-01',
        fact_ids: ['fact:future-01'],
        title: '慢性心衰合并洋地黄毒性反应病例',
        department: '内科护理学',
        exam_subjects: ['专业实践能力'],
        vignette: '患者，女，68岁，因风湿性心脏病长期口服地高辛，近2日出现黄绿视、食欲减退，心率52次/分。',
        questions: [
          {
            id: 'case-q:future-01',
            question_type: 'A3',
            stem: '针对该患者当前情况，护士首要采取的措施是？',
            options: ['继续按原剂量服药', '立即停药并通知医师', '指导高钾饮食即可', '嘱其卧床观察明日再测'],
            correct_index: 1,
            correct_answer: 'B',
          },
        ],
        revision: 1,
        review_status: 'pending_medical_review',
        production_release_status: 'blocked',
      },
    ],
  };

}

test('synthetic bootstrap: initialize, repeat and upgrade without losing learner state', () => {
  const v1 = fixture();
  v1.package_id = 'synthetic-v1';
  v1.package_family = 'synthetic';
  const first = JSON.stringify(signPackage(v1));
  const boot = applyBundledKnowledgePackage(createDefaultState(), first);
  assert.equal(boot.status, 'initialized', boot.error);
  assert.equal(applyBundledKnowledgePackage(boot.nextState, first).status, 'up-to-date');
  const card = boot.nextState.cards.find(c => c.externalMeta)!;
  card.starred = true;
  card.suspended = true;
  card.fsrs.reps = 2;
  const v2 = structuredClone(v1);
  v2.release_sequence++;
  v2.package_id = 'synthetic-v2';
  v2.cards.push({ ...v1.cards[0], id: 'extra' });
  v2.counts.cards++;
  const upgrade = applyBundledKnowledgePackage(boot.nextState, JSON.stringify(signPackage(v2)));
  assert.equal(upgrade.status, 'upgraded', upgrade.error);
  assert.equal(upgrade.summary?.addedCards, 1);
  const saved = upgrade.nextState.cards.find(c => c.id === card.id)!;
  assert.ok(saved.starred && saved.suspended && saved.fsrs.reps === 2);
  assert.equal(applyBundledKnowledgePackage(upgrade.nextState, first).status, 'newer-installed');
  assert.equal(applyBundledKnowledgePackage(boot.nextState, first.replace('synthetic-v1', 'tampered')).status, 'error');
});

test('forward-compatible built-in schema: syllabus_nodes, questions (MCQ), and cases persist cleanly across validation and migration', () => {
  const signedRaw = JSON.stringify(signPackage(fixture()));
  const base = createDefaultState();
  const res = applyBundledKnowledgePackage(base, signedRaw, new Date('2026-12-20T08:00:00Z'));

  assert.equal(res.status, 'initialized', res.error);
  assert.equal(res.changed, true);

  const ext = res.nextState.externalKnowledge!;
  assert.equal(Object.keys(ext.syllabusNodes ?? {}).length, 2);
  assert.equal(Object.keys(ext.questions ?? {}).length, 1);
  assert.equal(Object.keys(ext.cases ?? {}).length, 1);
  assert.equal(ext.questions!['mcq:future-01'].correct_answer, 'B');
  assert.equal(ext.cases!['case:future-01'].department, '内科护理学');

  // Verify Zod PersistedStateSchema & migrateStudyState round-trip preserve all new structures
  const parsedState = PersistedStateSchema.safeParse(res.nextState);
  assert.equal(parsedState.success, true, parsedState.success ? '' : parsedState.error.message);

  const migrated = migrateStudyState(JSON.parse(JSON.stringify(res.nextState)), base);
  assert.equal(Object.keys(migrated.externalKnowledge?.syllabusNodes ?? {}).length, 2);
  assert.equal(Object.keys(migrated.externalKnowledge?.questions ?? {}).length, 1);
  assert.equal(Object.keys(migrated.externalKnowledge?.cases ?? {}).length, 1);
});

test('rejects malformed, duplicate and dangling extension data before installing any cards', () => {
  for (const mutate of [
    (p: ReturnType<typeof fixture>) => p.questions.push(p.questions[0]),
    (p: ReturnType<typeof fixture>) => p.questions[0].correct_index = 4,
    (p: ReturnType<typeof fixture>) => p.questions[0].correct_answer = 'C',
    (p: ReturnType<typeof fixture>) => p.questions[0].fact_id = 'missing',
    (p: ReturnType<typeof fixture>) => p.cases[0].fact_ids.push('missing'),
    (p: ReturnType<typeof fixture>) => p.cases[0].questions[0].options = [],
    (p: ReturnType<typeof fixture>) => p.cases[0].questions[0].id = p.questions[0].id,
    (p: ReturnType<typeof fixture>) => p.syllabus_nodes[0].parent_id = p.syllabus_nodes[1].id,
    (p: ReturnType<typeof fixture>) => p.syllabus_nodes[1].parent_id = 'unknown',
  ]) {
    const pack = fixture();
    mutate(pack);
    const base = createDefaultState();
    const result = applyBundledKnowledgePackage(base, JSON.stringify(signPackage(pack)));
    assert.equal(result.status, 'error');
    assert.equal(result.nextState, base);
  }
});

test('extension ownership and revision checks survive migration', () => {
  const raw = (p: ReturnType<typeof fixture>) => JSON.stringify(signPackage(p));
  const base = createDefaultState();
  const first = applyBundledKnowledgePackage(base, raw(fixture()));
  const state = migrateStudyState(JSON.parse(JSON.stringify(first.nextState)), base);
  const p = fixture();
  p.package_id += '-next';
  p.release_sequence++;
  p.questions[0].stem += ' amended';
  assert.equal(applyBundledKnowledgePackage(state, raw(p)).status, 'error');
  p.questions[0].revision++;
  const updated = applyBundledKnowledgePackage(state, raw(p));
  assert.equal(updated.status, 'upgraded', updated.error);
  p.release_sequence++;
  p.questions[0].revision--;
  assert.equal(applyBundledKnowledgePackage(updated.nextState, raw(p)).status, 'error');
  const other = { ...p, package_family: 'other', package_id: 'other-v1',
    facts: [], cards: [], questions: [], cases: [], counts: undefined };
  const conflict = applyBundledKnowledgePackage(state, JSON.stringify(signPackage(other)));
  assert.equal(conflict.status, 'error');
  assert.match(conflict.error!, /来源冲突/);
});
