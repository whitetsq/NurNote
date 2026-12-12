import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSubjectMastery } from './fsrsEngine';
import { formatExamAlignmentLabel, formatReviewStatusLabel } from './externalKnowledge';
import { SEED_KNOWLEDGE_ENTRIES } from '../data/knowledgeDictionarySeed';
import { createSeedFlashcards, SEED_MISTAKES } from '../data/nursingSeed';
import {
  buildTimedReviewQueue,
  createCardDraftFromEntry,
  filterFlashcardsByQuery,
  findDuplicateCardForEntry,
  parseClozeSegments,
  searchAllStudyItems,
  searchKnowledgeEntries,
} from './knowledgeSearch';

test('searchKnowledgeEntries matches acronym aliases without pre-filtering subject', () => {
  const copdHits = searchKnowledgeEntries(SEED_KNOWLEDGE_ENTRIES, 'COPD');
  assert.ok(copdHits.length >= 1);
  assert.equal(copdHits[0].entry.id, 'ke-copd-o2');

  const dkaHits = searchKnowledgeEntries(SEED_KNOWLEDGE_ENTRIES, 'DKA');
  assert.ok(dkaHits.length >= 1);
  assert.equal(dkaHits[0].entry.id, 'ke-dka');
});

test('searchKnowledgeEntries supports reverse mnemonic search and drug/symptom lookup', () => {
  const mnemonicHits = searchKnowledgeEntries(SEED_KNOWLEDGE_ENTRIES, '呼十六');
  assert.ok(mnemonicHits.length >= 1);
  assert.equal(mnemonicHits[0].entry.id, 'ke-mgso4');

  const symptomHits = searchKnowledgeEntries(SEED_KNOWLEDGE_ENTRIES, '粉红色泡沫痰');
  assert.ok(symptomHits.length >= 1);
  assert.equal(symptomHits[0].entry.id, 'ke-acute-lhf');
});

test('parseClozeSegments splits normal text and {{blank}} tokens cleanly', () => {
  const segs = parseClozeSegments('成人心率 ＜ {{60 次/分}}（婴幼儿 ＜ {{80 次/分}}）应停药。');
  assert.equal(segs.length, 5);
  assert.deepEqual(segs[1], { type: 'blank', value: '60 次/分', blankIndex: 0 });
  assert.deepEqual(segs[3], { type: 'blank', value: '80 次/分', blankIndex: 1 });
});

test('buildTimedReviewQueue respects 1/3/5-minute card budgets deterministically', () => {
  const now = new Date('2026-04-01T08:00:00.000Z');
  const cards = createSeedFlashcards(now);
  assert.equal(buildTimedReviewQueue(cards, 1, now).length, 3);
  assert.equal(buildTimedReviewQueue(cards, 3, now).length, 8);
  assert.equal(buildTimedReviewQueue(cards, 5, now).length, 15);
});

test('findDuplicateCardForEntry prevents duplicate cards and createCardDraftFromEntry honors suggestedCloze & structured comparisons', () => {
  const cards = createSeedFlashcards();
  const existing = findDuplicateCardForEntry(cards, 'ke-digitalis');
  assert.ok(existing);
  assert.equal(existing?.id, 'fc-01');

  assert.equal(findDuplicateCardForEntry(cards, 'ke-fever-types'), undefined);

  // Entry with suggestedCloze uses it directly for cloze card
  const acuteLhf = SEED_KNOWLEDGE_ENTRIES.find((e) => e.id === 'ke-acute-lhf')!;
  assert.ok(acuteLhf.suggestedCloze);
  assert.ok(acuteLhf.clinicalUpdate);
  const lhfCloze = createCardDraftFromEntry(acuteLhf, 'cloze');
  assert.equal(lhfCloze.clozeText, acuteLhf.suggestedCloze);

  // Entry with structured comparison rows builds genuine side-by-side comparisonPair
  const lhfComp = createCardDraftFromEntry(acuteLhf, 'comparison');
  assert.equal(lhfComp.cardKind, 'comparison');
  assert.ok(lhfComp.comparisonPair);
  assert.equal(lhfComp.comparisonPair?.titleA, '急性左心衰（肺水肿）');
  assert.equal(lhfComp.comparisonPair?.titleB, '休克患者');
  assert.ok((lhfComp.comparisonPair?.rows.length ?? 0) >= 2);
  // Ensure summary is never blindly stuffed into column B
  assert.notEqual(lhfComp.comparisonPair?.rows[0]?.a, acuteLhf.summary);
});

test('searchAllStudyItems returns unified hits across dictionary entries, custom flashcards, and mistakes', () => {
  const cards = createSeedFlashcards();
  const customCard = {
    ...cards[0],
    id: 'fc-custom-notes-1',
    knowledgeEntryId: undefined,
    front: '洋地黄自制笔记卡：排钾利尿剂合用风险',
  };
  const hits = searchAllStudyItems(
    SEED_KNOWLEDGE_ENTRIES,
    [customCard, ...cards],
    SEED_MISTAKES,
    '洋地黄',
    10
  );
  const kinds = new Set(hits.map((h) => h.kind));
  assert.ok(kinds.has('entry'));
  assert.ok(kinds.has('card'));
  assert.ok(kinds.has('mistake'));
});


test('quick sessions exclude future cards and lookup ignores paused prompts', () => {
  const now = new Date();
  const [future, hidden, ready] = createSeedFlashcards(now);
  future.fsrs.due = new Date(now.getTime() + 3600000).toISOString();
  hidden.suspended = true;
  assert.deepEqual(buildTimedReviewQueue([future, hidden, ready], 1, now), [ready]);
  assert.deepEqual(searchAllStudyItems([], [hidden], [], hidden.front), []);
  assert.ok(computeSubjectMastery([ready]).every(s => s.masteryPercent === 0));
});

test('negative or unfamiliar labels never imply approval', () => {
  for (const status of ['unverified', 'not_approved', 'pending', 'unknown']) {
    assert.notEqual(formatReviewStatusLabel(status), '已审核');
  }
  assert.equal(formatReviewStatusLabel('approved'), '已审核');
  assert.equal(formatExamAlignmentLabel('unconfirmed'), '候选考点待确认');
});

test('quick lookup keeps literal matches first and expands only complete terms', () => {
  const make = (front: string) => ({ ...createSeedFlashcards()[0], front, back: '', mnemonic: '', chapter: '' });
  const cards = ['甲状腺功能亢进症 评估', '甲亢 评估', '甲状腺功能减退症', '心肺复苏'].map(make);
  assert.deepEqual(filterFlashcardsByQuery(cards, '甲亢 评估'), [cards[1], cards[0]]);
  assert.deepEqual(filterFlashcardsByQuery(cards, 'ＣＰＲ'), [cards[3]]);
  assert.deepEqual(filterFlashcardsByQuery(cards, 'CP'), []);
  assert.deepEqual(filterFlashcardsByQuery(cards, '甲亢 心肺'), []);
});
