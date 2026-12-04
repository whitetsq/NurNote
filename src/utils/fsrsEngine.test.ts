import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSubjectMastery,
  createStudyFlashcard,
  getDueCards,
  getSchedulingPreview,
  reviewFlashcard,
} from './fsrsEngine';

test('createStudyFlashcard initializes a due FSRS card', () => {
  const now = new Date('2026-12-03T08:00:00.000Z');
  const card = createStudyFlashcard(
    {
      id: 't-1',
      subject: '专业知识',
      chapter: '循环系统',
      front: '洋地黄停药心率？',
      back: '成人 < 60 次/分',
      mnemonic: '成人六十婴八十',
      linkNote: '低钾诱发中毒',
    },
    now
  );

  assert.equal(card.fsrs.reps, 0);
  assert.equal(card.fsrs.lapses, 0);
  assert.equal(getDueCards([card], now).length, 1);
});

test('reviewFlashcard schedules Good/Easy into the future and Again sooner', () => {
  const now = new Date('2026-12-03T08:00:00.000Z');
  const card = createStudyFlashcard(
    {
      id: 't-2',
      subject: '基础知识',
      chapter: '儿科',
      front: '前囟闭合时间？',
      back: '1～1.5 岁',
      mnemonic: '前囟一岁半闭合',
      linkNote: '凹陷脱水隆起颅高压',
    },
    now
  );

  const preview = getSchedulingPreview(card, now);
  assert.ok(preview.Again.length > 0);
  assert.ok(preview.Good.length > 0);
  assert.ok(preview.Easy.length > 0);

  const afterEasy = reviewFlashcard(card, 'Easy', now);
  assert.equal(afterEasy.fsrs.reps, 1);
  assert.ok(new Date(afterEasy.fsrs.due).getTime() > now.getTime());

  const afterAgain = reviewFlashcard(card, 'Again', now);
  assert.ok(new Date(afterAgain.fsrs.due).getTime() < new Date(afterEasy.fsrs.due).getTime());
});

test('computeSubjectMastery aggregates all four nursing subjects accurately', () => {
  const now = new Date('2026-12-03T08:00:00.000Z');
  const c1 = createStudyFlashcard(
    {
      id: 's1',
      subject: '专业知识',
      chapter: '呼吸',
      front: 'Q1',
      back: 'A1',
      mnemonic: 'M1',
      linkNote: 'L1',
    },
    now
  );
  const c1Easy = reviewFlashcard(c1, 'Easy', now);

  const c2 = createStudyFlashcard(
    {
      id: 's2',
      subject: '基础知识',
      chapter: '消化',
      front: 'Q2',
      back: 'A2',
      mnemonic: 'M2',
      linkNote: 'L2',
    },
    now
  );

  const stats = computeSubjectMastery([c1Easy, c2], now);
  assert.equal(stats.length, 4);
  const prof = stats.find((s) => s.subject === '专业知识')!;
  const basic = stats.find((s) => s.subject === '基础知识')!;
  assert.equal(prof.totalCards, 1);
  assert.equal(prof.dueCards, 0);
  assert.ok(prof.masteryPercent > basic.masteryPercent);
});
