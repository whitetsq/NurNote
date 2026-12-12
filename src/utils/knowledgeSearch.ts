import type {
  CardComparisonPair,
  CardKind,
  ComparisonRow,
  KnowledgeComparison,
  KnowledgeEntry,
  MicroSessionMinutes,
  MistakeRecord,
  NursingSubject,
  StudyFlashcard,
} from '../types/study';
import { getDueCards, isFlashcardRevoked } from './fsrsEngine';

export interface KnowledgeSearchMatch {
  entry: KnowledgeEntry;
  score: number;
  matchedIn: 'title' | 'alias' | 'mnemonic' | 'keyPoint' | 'comparison' | 'summary' | 'chapter';
}

export interface UnifiedSearchHit {
  kind: 'entry' | 'card' | 'mistake';
  id: string;
  title: string;
  subtitle: string;
  subject: NursingSubject;
  score: number;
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
  { minutes: 1, label: '约 1 分钟', subtitle: '3 张速记', cardLimit: 3 },
  { minutes: 3, label: '约 3 分钟', subtitle: '8 张复习', cardLimit: 8 },
  { minutes: 5, label: '约 5 分钟', subtitle: '15 张巩固', cardLimit: 15 },
];

export const CARD_KIND_LABELS: Record<CardKind, string> = {
  concept: '概念卡',
  cloze: '填空卡',
  comparison: '对比卡',
};

function normalizeQuery(raw: string): string {
  return raw.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function getComparisonSearchText(comp: KnowledgeComparison): string {
  const parts: string[] = [];
  if (comp.versus) parts.push(comp.versus);
  if (comp.distinction) parts.push(comp.distinction);
  if (comp.titleA) parts.push(comp.titleA);
  if (comp.titleB) parts.push(comp.titleB);
  if (comp.rows) {
    for (const r of comp.rows) {
      parts.push(r.aspect, r.a, r.b);
    }
  }
  return parts.join(' ');
}

/**
 * Convert a KnowledgeComparison (structured or legacy) into a clean CardComparisonPair.
 */
export function normalizeComparisonToPair(
  comp: KnowledgeComparison,
  fallbackTitle: string
): CardComparisonPair {
  if (comp.titleA && comp.titleB && comp.rows && comp.rows.length > 0) {
    return {
      titleA: comp.titleA,
      titleB: comp.titleB,
      rows: comp.rows.map((r) => ({ aspect: r.aspect, a: r.a, b: r.b })),
    };
  }

  const parts = (comp.versus ?? '').split(/\s+vs\s+/i);
  const titleA = comp.titleA?.trim() || parts[0]?.trim() || fallbackTitle;
  const titleB = comp.titleB?.trim() || parts[1]?.trim() || '对比项';

  // Split legacy semicolon-separated A vs B distinction cleanly when possible
  const rawDist = (comp.distinction ?? '').trim();
  const splitParts = rawDist
    .split(/[；;]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const rows: ComparisonRow[] =
    splitParts.length >= 2
      ? [
          {
            aspect: '核心特征',
            a: splitParts[0],
            b: splitParts.slice(1).join('；'),
          },
        ]
      : [
          {
            aspect: '鉴别要点',
            a: rawDist || '待补充对比内容',
            b: '点击右上角「编辑」补充两列细项',
          },
        ];

  return { titleA, titleB, rows };
}

/**
 * Cross-subject weighted search across KnowledgeEntry fields without requiring subject pre-selection.
 * Supports titles, aliases/abbreviations (e.g. COPD/DKA/CPR), numbers, symptoms, comparisons, clinical updates, and reverse mnemonic lookup.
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
    const clinical = (entry.clinicalUpdate ?? '').toLowerCase();
    const chapter = `${entry.subject} ${entry.chapter}`.toLowerCase();
    const keyPointsText = entry.keyPoints.join(' ').toLowerCase();
    const comparisonsText = entry.comparisons
      .map(getComparisonSearchText)
      .join(' ')
      .toLowerCase();
    const fullCorpus = `${title} ${aliases.join(' ')} ${mnemonic} ${summary} ${clinical} ${keyPointsText} ${comparisonsText} ${chapter}`;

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

    if (keyPointsText.includes(q) || clinical.includes(q)) {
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

    if (score === 0) {
      score = 25;
      matchedIn = 'keyPoint';
    }

    if (entry.starred) {
      score += 5;
    }

    matches.push({ entry, score, matchedIn });
  }

  return matches.sort(
    (a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title, 'zh-CN')
  );
}

/**
 * Search flashcards by front, back, clozeText, comparisonPair, mnemonic, chapter, or subject.
 */
// Expand a whole lookup term only. Do not infer diagnoses from symptoms or related topics.
const termGroups = [
  ['心衰', '心力衰竭'], ['左心衰', '左心力衰竭'], ['右心衰', '右心力衰竭'],
  ['冠心病', '冠状动脉粥样硬化性心脏病'], ['慢支', '慢性支气管炎'],
  ['慢性肾衰', '慢性肾功能衰竭'], ['甲亢', '甲状腺功能亢进症'],
  ['脑卒中', '脑中风', '中风'], ['心梗', '心肌梗死'],
  ['cpr', '心肺复苏'], ['copd', '慢阻肺', '慢性阻塞性肺疾病'],
  ['dka', '糖尿病酮症酸中毒'],
];

function cardTerms(token: string) {
  return termGroups.find(group => group.includes(token)) ?? [token];
}

export function filterFlashcardsByQuery(
  cards: StudyFlashcard[],
  rawQuery: string
): StudyFlashcard[] {
  const q = normalizeQuery(rawQuery);
  if (!q) return cards;
  const tokens = q.split(' ').filter(Boolean);
  const groups = tokens.map(cardTerms);
  const direct: StudyFlashcard[] = [];
  const expanded: StudyFlashcard[] = [];
  for (const c of cards) {
    const compText = c.comparisonPair
      ? `${c.comparisonPair.titleA} ${c.comparisonPair.titleB} ${c.comparisonPair.rows
          .map((r) => `${r.aspect} ${r.a} ${r.b}`)
          .join(' ')}`
      : '';
    const extText = c.externalMeta
      ? `${c.externalMeta.externalCardId ?? ''} ${c.externalMeta.candidateId} ${c.externalMeta.candidatePath.join(' ')} ${c.externalMeta.factId} ${c.externalMeta.requirement} ${(c.externalMeta.examSubjects ?? []).join(' ')}`
      : '';
    const corpus = `${c.front} ${c.back} ${c.clozeText ?? ''} ${compText} ${c.mnemonic} ${c.chapter} ${c.subject} ${extText}`.normalize('NFKC').toLowerCase();
    if (tokens.every(tok => corpus.includes(tok))) direct.push(c);
    else if (groups.every(group => group.some(term => corpus.includes(term)))) expanded.push(c);
  }
  return direct.concat(expanded);
}

/**
 * Unified Home search across dictionary entries, user/custom flashcards, and mistake records.
 */
export function searchAllStudyItems(
  entries: KnowledgeEntry[],
  cards: StudyFlashcard[],
  mistakes: MistakeRecord[],
  rawQuery: string,
  limit = 7
): UnifiedSearchHit[] {
  const q = normalizeQuery(rawQuery);
  if (!q) return [];
  const tokens = q.split(' ').filter(Boolean);

  const hits: UnifiedSearchHit[] = [];

  // 1. Dictionary entries (highest priority)
  const dictMatches = searchKnowledgeEntries(entries, rawQuery).slice(0, 5);
  for (const m of dictMatches) {
    hits.push({
      kind: 'entry',
      id: m.entry.id,
      title: m.entry.title,
      subtitle: m.entry.summary,
      subject: m.entry.subject,
      score: m.score + 20,
    });
  }

  // 2. Flashcards not already covered by top dictionary entry hits
  const matchedEntryIds = new Set(dictMatches.map((m) => m.entry.id));
  for (const card of filterFlashcardsByQuery(cards, rawQuery)) {
    if (card.suspended || isFlashcardRevoked(card)) continue;
    if (card.knowledgeEntryId && matchedEntryIds.has(card.knowledgeEntryId)) continue;
    hits.push({
      kind: 'card',
      id: card.id,
      title: card.front,
      subtitle: card.back,
      subject: card.subject,
      score: 55,
    });
  }

  // 3. Mistake records
  for (const mk of mistakes) {
    const corpus = `${mk.title} ${mk.questionExtract} ${mk.correctAnswer} ${mk.mnemonic} ${mk.chapter} ${mk.subject}`.toLowerCase();
    if (!tokens.every((t) => corpus.includes(t))) continue;
    hits.push({
      kind: 'mistake',
      id: mk.id,
      title: mk.title,
      subtitle: mk.correctAnswer,
      subject: mk.subject,
      score: 60,
    });
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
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

// Keep FSRS priority for scheduled reviews. Vary new prompts within the
// remaining budget, with no automatic early review of future cards.
export function buildTimedReviewQueue(
  cards: StudyFlashcard[],
  durationMin: MicroSessionMinutes,
  now: Date = new Date()
): StudyFlashcard[] {
  const limit = MICRO_SESSION_PRESETS.find(p => p.minutes === durationMin)!.cardLimit;
  const due = getDueCards(cards, now);
  const picked = due.filter(c => c.fsrs.reps > 0 || c.externalMeta?.needsRelearn).slice(0, limit);
  const seen = new Set(picked.map(c => c.externalMeta?.candidateId ?? c.id));
  const deferred: StudyFlashcard[] = [];
  for (const card of due) {
    if (picked.length === limit) break;
    if (card.fsrs.reps || card.externalMeta?.needsRelearn) continue;
    const key = card.externalMeta?.candidateId ?? card.id;
    if (seen.has(key)) deferred.push(card);
    else {
      picked.push(card);
      seen.add(key);
    }
  }
  return picked.concat(deferred.slice(0, limit - picked.length));
}

/**
 * Detect whether a flashcard for a KnowledgeEntry (and optional cardKind) already exists.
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
 * Build a structured flashcard payload directly from a KnowledgeEntry for one-tap "加入记忆卡".
 * - Comparison cards use genuine structured comparison rows when available.
 * - Cloze cards honor entry.suggestedCloze directly when provided.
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
  const sourceLabel =
    entry.sourceRefs.length > 0
      ? entry.sourceRefs.join(' · ')
      : entry.originNote || '来自知识词典';

  if (preferredKind === 'comparison' && entry.comparisons.length > 0) {
    const firstComp = entry.comparisons[0];
    const pair = normalizeComparisonToPair(firstComp, entry.title);
    const heading =
      firstComp.versus || `${pair.titleA} vs ${pair.titleB}`;
    const summaryBack =
      firstComp.distinction ||
      pair.rows.map((r) => `${r.aspect}：${pair.titleA}为${r.a}；${pair.titleB}为${r.b}`).join('。');
    return {
      subject: entry.subject,
      chapter: entry.chapter,
      cardKind: 'comparison',
      knowledgeEntryId: entry.id,
      front: `鉴别对比：${heading}`,
      back: summaryBack,
      comparisonPair: pair,
      mnemonic: entry.mnemonic,
      linkNote: sourceLabel,
    };
  }

  if (preferredKind === 'cloze') {
    let clozeText: string;
    if (entry.suggestedCloze && entry.suggestedCloze.includes('{{')) {
      clozeText = entry.suggestedCloze;
    } else {
      const sourceSentence = firstPoint;
      const autoCloze = sourceSentence.replace(
        /(\d+(?:[～\-–.]\d+)?\s*(?:%|ml\/h|ml\/24h|ml|mmHg|mmol\/L|μmol\/L|次\/分|滴\/分|小时|分钟|天|周|岁|cm|g|mg|U\/ml|L\/min))/gi,
        '{{$1}}'
      );
      clozeText = autoCloze.includes('{{')
        ? autoCloze
        : `${entry.title}核心记住：{{${entry.summary.slice(0, 36)}}}。`;
    }
    return {
      subject: entry.subject,
      chapter: entry.chapter,
      cardKind: 'cloze',
      knowledgeEntryId: entry.id,
      front: `填空回忆：${entry.title}`,
      clozeText,
      back: allPoints || entry.summary,
      mnemonic: entry.mnemonic,
      linkNote: sourceLabel,
    };
  }

  const firstComp = entry.comparisons[0];
  const compHint = firstComp
    ? `易混：${firstComp.versus || `${firstComp.titleA ?? ''} vs ${firstComp.titleB ?? ''}`} — ${
        firstComp.distinction ||
        firstComp.rows?.[0]?.aspect ||
        ''
      }`
    : sourceLabel;

  return {
    subject: entry.subject,
    chapter: entry.chapter,
    cardKind: 'concept',
    knowledgeEntryId: entry.id,
    front: `${entry.title}的核心考点与护理要点是什么？`,
    back: `${entry.summary} ${allPoints}`.trim(),
    mnemonic: entry.mnemonic,
    linkNote: compHint,
  };
}
