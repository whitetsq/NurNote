import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyForDate,
  computeDailyCompletionPercent,
  getDaysUntilExam,
  identifyWeakestSubject,
  SHIFT_GOALS,
  updateStreakOnActivity,
} from './studyStats';
import { createStudyFlashcard } from './fsrsEngine';
import type { MistakeRecord } from '../types/study';

test('shift modes scale daily card targets appropriately', () => {
  assert.ok(SHIFT_GOALS.night.cardTarget < SHIFT_GOALS.day.cardTarget);
  assert.ok(SHIFT_GOALS.day.cardTarget < SHIFT_GOALS.off.cardTarget);
});

test('computeDailyCompletionPercent hits 100 when all targets are met', () => {
  const pct = computeDailyCompletionPercent(
    {
      dateKey: '2026-12-03',
      cardsReviewed: 5,
      casesCompleted: 1,
      mistakesAnalyzed: 0,
      podcastsListened: 1,
    },
    'night'
  );
  assert.equal(pct, 100);

  const partial = computeDailyCompletionPercent(
    {
      dateKey: '2026-12-03',
      cardsReviewed: 5,
      casesCompleted: 0,
      mistakesAnalyzed: 0,
      podcastsListened: 0,
    },
    'night'
  );
  assert.equal(partial, 55);
});

test('getDaysUntilExam calculates remaining days cleanly', () => {
  const now = new Date('2026-12-03T14:30:00');
  assert.equal(getDaysUntilExam('2026-12-13', now), 10);
  assert.equal(getDaysUntilExam('2026-12-01', now), 0);
});

test('updateStreakOnActivity increments on consecutive days and resets after gap', () => {
  const sameDay = updateStreakOnActivity(4, '2026-12-03', '2026-12-03');
  assert.equal(sameDay.streakDays, 4);

  const nextDay = updateStreakOnActivity(4, '2026-12-02', '2026-12-03');
  assert.equal(nextDay.streakDays, 5);

  const afterGap = updateStreakOnActivity(4, '2026-11-29', '2026-12-03');
  assert.equal(afterGap.streakDays, 1);
});

test('identifyWeakestSubject prioritizes subject with unmastered mistakes', () => {
  const now = new Date('2026-12-03T08:00:00.000Z');
  const cards = [
    createStudyFlashcard(
      { id: '1', subject: '基础知识', chapter: 'A', front: 'f', back: 'b', mnemonic: 'm', linkNote: 'l' },
      now
    ),
    createStudyFlashcard(
      { id: '2', subject: '相关专业知识', chapter: 'B', front: 'f', back: 'b', mnemonic: 'm', linkNote: 'l' },
      now
    ),
  ];
  const mistakes: MistakeRecord[] = [
    {
      id: 'm1',
      title: '血气分析错误',
      subject: '相关专业知识',
      chapter: '呼吸',
      questionExtract: '...',
      correctAnswer: '...',
      trapAnalysis: '...',
      fourSubjectLink: { basic: '', related: '', professional: '', practice: '' },
      mnemonic: '',
      flashcardFront: '',
      flashcardBack: '',
      mastered: false,
      addedToDeck: false,
      createdAt: now.toISOString(),
    },
  ];

  const weak = identifyWeakestSubject(cards, mistakes, now);
  assert.equal(weak.subject, '相关专业知识');
  assert.equal(weak.unmasteredMistakes, 1);
});

test('night shift resets all daily counters once on date change', () => {
  const previous = { dateKey: '2026-12-12', cardsReviewed: 3, casesCompleted: 1,
    mistakesAnalyzed: 2, podcastsListened: 1 };
  assert.equal(dailyForDate(previous, previous.dateKey), previous);
  assert.deepEqual(dailyForDate(previous, '2026-12-13'), {
    dateKey: '2026-12-13', cardsReviewed: 0, casesCompleted: 0,
    mistakesAnalyzed: 0, podcastsListened: 0,
  });
});
