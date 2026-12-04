import type {
  CardKind,
  KnowledgeEntry,
  MicroSessionMinutes,
  NursingSubject,
  StudyFlashcard,
} from '../types/study';
import { getDueCards } from './fsrsEngine';

export interface KnowledgeSearchMatch {
  entry: KnowledgeEntry;
  score: number;
  matchedIn: 'title' | 'alias' | 'mnemonic' | 'keyPoint' | 'comparison' | 'summary' | 'chapter';
}

export interface ClozeSegment {
  type: 'text' | 'blank';
  value: string;
  blankIndex?: number;
}

export const MICRO_SESSION_PRESETS: Array<{
  minutes: MicroSessionMinutes;
  label: string;
  subtitle: string;
  cardLimit: number;
}> = [
  { minutes: 1, label: '1 分钟', subtitle: '快速记忆', cardLimit: 3 },
  { minutes: 3, label: '3 分钟', subtitle: '碎片复习', cardLimit: 8 },
  { minutes: 5, label: '5 分钟', subtitle: '集中巩固', cardLimit: 15 },
];

export const CARD_KIND_LABELS: Record<CardKind, string> = {
  concept: '概念卡',
  cloze: '填空卡',
  comparison: '对比卡',
};

function normalizeQuery(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Global weighted search across all KnowledgeEntry fields without requiring subject pre-selection.
 * Supports titles, aliases/abbreviations (e.g. COPD/DKA/CPR), numbers, symptoms, comparisons, and reverse mnemonic lookup.
 */
export function searchKnowledgeEntries(
  entries: KnowledgeEntry[],
  rawQuery: string,
  options?: { subject?: NursingSubject | '全部'; starredOnly?: boolean }
): KnowledgeSearchMatch[] {
  const filtered = entries.filter((entry) => {
    if (options?.subject && options.subject !== '全部' && entry.subject !== options.subject) {
      return false;
    }
    if (options?.starredOnly && !entry.starred) {
      return false;
    }
    return true;
  });

  const q = normalizeQuery(rawQuery);
  if (!q) {
    return filtered.map((entry) => ({ entry, score: 1, matchedIn: 'title' }));
  }

  const tokens = q.split(' ').filter(Boolean);
  const matches: KnowledgeSearchMatch[] = [];

  for (const entry of filtered) {
    const title = entry.title.toLowerCase();
    const aliases = entry.aliases.map((a) => a.toLowerCase());
    const mnemonic = entry.mnemonic.toLowerCase();
    const summary = entry.summary.toLowerCase();
    const chapter = `${entry.subject} ${entry.chapter}`.toLowerCase();
    const keyPointsText = entry.keyPoints.join(' ').toLowerCase();
    const comparisonsText = entry.comparisons
      .map((c) => `${c.versus} ${c.distinction}`)
      .join(' ')
      .toLowerCase();
    const fullCorpus = `${title} ${aliases.join(' ')} ${mnemonic} ${summary} ${keyPointsText} ${comparisonsText} ${chapter}`;

    // Multi-token queries must match every token somewhere in the entry
    if (!tokens.every((tok) => fullCorpus.includes(tok))) {
      continue;
    }

    let score = 0;
    let matchedIn: KnowledgeSearchMatch['matchedIn'] = 'summary';

    if (title === q) {
      score += 120;
      matchedIn = 'title';
    } else if (title.includes(q)) {
      score += 90;
      matchedIn = 'title';
    }

    if (aliases.some((a) => a === q)) {
      score += 110;
      if (matchedIn !== 'title') matchedIn = 'alias';
    } else if (aliases.some((a) => a.includes(q))) {
      score += 75;
      if (matchedIn !== 'title') matchedIn = 'alias';
    }

    if (mnemonic.includes(q)) {
      score += 65;
      if (score <= 65) matchedIn = 'mnemonic';
    }

    if (keyPointsText.includes(q)) {
      score += 50;
      if (score <= 50) matchedIn = 'keyPoint';
    }

    if (comparisonsText.includes(q)) {
      score += 45;
      if (score <= 45) matchedIn = 'comparison';
    }

    if (summary.includes(q)) {
      score += 40;
      if (score <= 40) matchedIn = 'summary';
    }

    if (chapter.includes(q)) {
      score += 30;
      if (score <= 30) matchedIn = 'chapter';
    }

    // Fallback partial multi-token score
    if (score === 0) {
      score = 25;
      matchedIn = 'keyPoint';
    }

    if (entry.starred) {
      score += 5;
    }

    matches.push({ entry, score, matchedIn });
  }

  return matches.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title, 'zh-CN'));
}

/**
 * Search flashcards by front, back, mnemonic, chapter, or subject.
 */
export function filterFlashcardsByQuery(cards: StudyFlashcard[], rawQuery: string): StudyFlashcard[] {
  const q = normalizeQuery(rawQuery);
  if (!q) return cards;
  const tokens = q.split(' ').filter(Boolean);
  return cards.filter((c) => {
    const corpus = `${c.front} ${c.back} ${c.clozeText ?? ''} ${c.mnemonic} ${c.chapter} ${c.subject}`.toLowerCase();
    return tokens.every((tok) => corpus.includes(tok));
  });
}

/**
 * Parse a cloze string containing {{hidden answer}} spans into renderable segments.
 */
export function parseClozeSegments(text: string): ClozeSegment[] {
  const segments: ClozeSegment[] = [];
  const regex = /\{\{([^{}]+)\}\}/g;
  let lastIndex = 0;
  let blankIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const answer = match[1].trim();
    if (answer) {
      segments.push({ type: 'blank', value: answer, blankIndex });
      blankIndex += 1;
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments;
}

/**
 * Build a timed micro-review card queue (1 min = 3 cards, 3 min = 8 cards, 5 min = 15 cards).
 * Prioritizes due & lapsed cards first; if fewer due cards exist than target, fills remaining from least-reviewed cards.
 */
export function buildTimedReviewQueue(
  cards: StudyFlashcard[],
  durationMin: MicroSessionMinutes,
  now: Date = new Date()
): StudyFlashcard[] {
  const preset = MICRO_SESSION_PRESETS.find((p) => p.minutes === durationMin) ?? MICRO_SESSION_PRESETS[1];
  const limit = Math.min(preset.cardLimit, cards.length);
  if (limit === 0) return [];

  const due = getDueCards(cards, now);
  if (due.length >= limit) {
    return due.slice(0, limit);
  }

  const pickedIds = new Set(due.map((c) => c.id));
  const extras = cards
    .filter((c) => !pickedIds.has(c.id))
    .sort((a, b) => {
      if (a.fsrs.reps !== b.fsrs.reps) return a.fsrs.reps - b.fsrs.reps;
      return new Date(a.fsrs.due).getTime() - new Date(b.fsrs.due).getTime();
    });

  return [...due, ...extras].slice(0, limit);
}

/**
 * Detect whether a flashcard for a KnowledgeEntry (or identical front + kind) already exists.
 */
export function findDuplicateCardForEntry(
  cards: StudyFlashcard[],
  knowledgeEntryId: string,
  cardKind?: CardKind
): StudyFlashcard | undefined {
  return cards.find((c) => {
    if (c.knowledgeEntryId !== knowledgeEntryId) return false;
    if (cardKind && (c.cardKind ?? 'concept') !== cardKind) return false;
    return true;
  });
}

/**
 * Build a structured flashcard payload directly from a KnowledgeEntry for one-tap "加入我的记忆卡".
 */
export function createCardDraftFromEntry(
  entry: KnowledgeEntry,
  preferredKind: CardKind = 'concept'
): {
  subject: NursingSubject;
  chapter: string;
  cardKind: CardKind;
  knowledgeEntryId: string;
  front: string;
  back: string;
  clozeText?: string;
  comparisonPair?: StudyFlashcard['comparisonPair'];
  mnemonic: string;
  linkNote: string;
} {
  const firstPoint = entry.keyPoints[0] ?? entry.summary;
  const allPoints = entry.keyPoints.join('；');

  if (preferredKind === 'comparison' && entry.comparisons.length > 0) {
    const firstComp = entry.comparisons[0];
    const parts = firstComp.versus.split(/\s+vs\s+/i);
    const titleA = parts[0]?.trim() || entry.title;
    const titleB = parts[1]?.trim() || '易混淆概念';
    return {
      subject: entry.subject,
      chapter: entry.chapter,
      cardKind: 'comparison',
      knowledgeEntryId: entry.id,
      front: `高频鉴别：${firstComp.versus}`,
      back: `${firstComp.distinction}（核心：${entry.summary}）`,
      comparisonPair: {
        titleA,
        titleB,
        rows: [
          { aspect: '核心鉴别要点', a: firstComp.distinction, b: entry.summary },
          ...(entry.keyPoints[0]
            ? [{ aspect: '考试红线', a: entry.keyPoints[0], b: entry.keyPoints[1] ?? entry.mnemonic }]
            : []),
        ],
      },
      mnemonic: entry.mnemonic,
      linkNote: entry.sourceRefs.join(' · ') || '来自知识词典',
    };
  }

  if (preferredKind === 'cloze') {
    // Automatically mask numeric/redline tokens inside first key point or summary for quick cloze recall
    const sourceSentence = firstPoint;
    const autoCloze = sourceSentence.replace(
      /(\d+(?:[～\-–.]\d+)?\s*(?:%|ml\/h|ml\/24h|ml|mmHg|mmol\/L|μmol\/L|次\/分|滴\/分|小时|分钟|天|周|岁|cm|g|mg|U\/ml|L\/min))/gi,
      '{{$1}}'
    );
    const clozeText = autoCloze.includes('{{')
      ? autoCloze
      : `${entry.title}核心记住：{{${entry.summary.slice(0, 36)}}}。`;
    return {
      subject: entry.subject,
      chapter: entry.chapter,
      cardKind: 'cloze',
      knowledgeEntryId: entry.id,
      front: `填空回忆：${entry.title}`,
      clozeText,
      back: allPoints || entry.summary,
      mnemonic: entry.mnemonic,
      linkNote: entry.sourceRefs.join(' · ') || '来自知识词典',
    };
  }

  return {
    subject: entry.subject,
    chapter: entry.chapter,
    cardKind: 'concept',
    knowledgeEntryId: entry.id,
    front: `${entry.title}的核心考点与护理红线是什么？`,
    back: `${entry.summary} ${allPoints}`.trim(),
    mnemonic: entry.mnemonic,
    linkNote: entry.comparisons[0]
      ? `易混提示：${entry.comparisons[0].versus} — ${entry.comparisons[0].distinction}`
      : entry.sourceRefs.join(' · ') || '来自知识词典',
  };
}
