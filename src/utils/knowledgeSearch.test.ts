import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_KNOWLEDGE_ENTRIES } from '../data/knowledgeDictionarySeed';
import { createSeedFlashcards } from '../data/nursingSeed';
import {
  buildTimedReviewQueue,
  createCardDraftFromEntry,
  findDuplicateCardForEntry,
  parseClozeSegments,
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

test('findDuplicateCardForEntry prevents duplicate cards for same entry and kind', () => {
  const cards = createSeedFlashcards();
  const existing = findDuplicateCardForEntry(cards, 'ke-digitalis');
  assert.ok(existing);
  assert.equal(existing?.id, 'fc-01');

  // Entry with no seed card yet (e.g. ke-fever-types) is not duplicated
  assert.equal(findDuplicateCardForEntry(cards, 'ke-fever-types'), undefined);

  const clozeDraft = createCardDraftFromEntry(
    SEED_KNOWLEDGE_ENTRIES.find((e) => e.id === 'ke-fever-types')!,
    'cloze'
  );
  assert.equal(clozeDraft.cardKind, 'cloze');
  assert.ok(clozeDraft.clozeText && clozeDraft.clozeText.includes('{{'));
});
