import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import {
  NURSING_SUBJECTS,
  type ContentVerificationStatus,
  type FsrsRatingKey,
  type NursingSubject,
  type SerializedFsrsCard,
  type StudyFlashcard,
} from '../types/study';

const scheduler = fsrs(
  generatorParameters({
    enable_fuzz: false,
    maximum_interval: 180,
  })
);

const RATING_MAP: Record<FsrsRatingKey, Grade> = {
  Again: Rating.Again,
  Hard: Rating.Hard,
  Good: Rating.Good,
  Easy: Rating.Easy,
};

export function serializeFsrsCard(card: Card): SerializedFsrsCard {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.toISOString() : undefined,
  };
}

export function deserializeFsrsCard(raw: SerializedFsrsCard): Card {
  return {
    due: new Date(raw.due),
    stability: raw.stability,
    difficulty: raw.difficulty,
    scheduled_days: raw.scheduled_days,
    learning_steps: raw.learning_steps ?? 0,
    reps: raw.reps,
    lapses: raw.lapses,
    state: raw.state as State,
    last_review: raw.last_review ? new Date(raw.last_review) : undefined,
  };
}

export function createInitialFsrsState(now: Date = new Date()): SerializedFsrsCard {
  const empty = createEmptyCard(now);
  return serializeFsrsCard(empty);
}

export function createStudyFlashcard(
  input: {
    id: string;
    subject: NursingSubject;
    chapter: string;
    cardKind?: StudyFlashcard['cardKind'];
    knowledgeEntryId?: string;
    front: string;
    back: string;
    clozeText?: string;
    comparisonPair?: StudyFlashcard['comparisonPair'];
    mnemonic: string;
    linkNote: string;
    source?: StudyFlashcard['source'];
    verificationStatus?: ContentVerificationStatus;
    externalMeta?: StudyFlashcard['externalMeta'];
    suspended?: boolean;
  },
  now: Date = new Date()
): StudyFlashcard {
  return {
    ...input,
    cardKind: input.cardKind ?? (input.clozeText ? 'cloze' : input.comparisonPair ? 'comparison' : 'concept'),
    verificationStatus:
      input.verificationStatus ??
      (input.source === 'seed'
        ? 'builtin'
        : input.source === 'external-pack'
          ? 'external-beta'
          : 'ai-unverified'),
    starred: false,
    createdAt: now.toISOString(),
    fsrs: createInitialFsrsState(now),
  };
}

export function reviewFlashcard(
  flashcard: StudyFlashcard,
  ratingKey: FsrsRatingKey,
  now: Date = new Date()
): StudyFlashcard {
  const card = deserializeFsrsCard(flashcard.fsrs);
  const recordLog = scheduler.repeat(card, now);
  const nextCard = recordLog[RATING_MAP[ratingKey]].card;
  return {
    ...flashcard,
    fsrs: serializeFsrsCard(nextCard),
  };
}

export function formatIntervalLabel(from: Date, to: Date): string {
  const diffMs = Math.max(0, to.getTime() - from.getTime());
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 60) {
    return `${Math.max(1, diffMin)}分钟`;
  }
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) {
    return `${diffHours}小时`;
  }
  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 30) {
    return `${diffDays}天`;
  }
  const diffMonths = (diffDays / 30).toFixed(1).replace(/\.0$/, '');
  return `${diffMonths}个月`;
}

export function getSchedulingPreview(
  flashcard: StudyFlashcard,
  now: Date = new Date()
): Record<FsrsRatingKey, string> {
  const card = deserializeFsrsCard(flashcard.fsrs);
  const recordLog = scheduler.repeat(card, now);
  return {
    Again: formatIntervalLabel(now, recordLog[Rating.Again].card.due),
    Hard: formatIntervalLabel(now, recordLog[Rating.Hard].card.due),
    Good: formatIntervalLabel(now, recordLog[Rating.Good].card.due),
    Easy: formatIntervalLabel(now, recordLog[Rating.Easy].card.due),
  };
}

export function isFlashcardRevoked(flashcard: StudyFlashcard): boolean {
  const status = flashcard.externalMeta?.lifecycleStatus;
  return status === 'revoked' || status === 'superseded';
}

export function cardMatchesSubject(
  flashcard: StudyFlashcard,
  subject: NursingSubject | '全部'
): boolean {
  if (subject === '全部') return true;
  if (flashcard.subject === subject) return true;
  if (flashcard.externalMeta?.examSubjects?.includes(subject)) return true;
  return false;
}

// Preview2 source records awaiting priority review. A revised record has a new digest.
// Keep the original deck and learner history intact, including manual access.
const heldForReview = new Set([
  'f601acc389aa40c82faa56c32df24efa1e069c4e07d01b39edcd3c83139ffdd3',
  'dbcf2f8673dc2c0ef8e2c75b2d14534669f41a1fdebf12a1732376610dd963a5',
  '1204c21cc1ea3aa70bc8235c612fb74bd38d9a8eff964d5ef125b431002afcb3',
  'c0f001c072117b17d005f2539dcaa3c4c8259af19a8ccaa2bbd3d7c268157448',
  '119a777558171d528744cc4c17bdd785a7223d76e69afed623b9162fb1aa6105',
]);

export function canAutoReview(card: StudyFlashcard): boolean {
  return !card.suspended && !isFlashcardRevoked(card) &&
    !heldForReview.has(card.externalMeta?.originRecordSha256 ?? '');
}

export function isCardDue(flashcard: StudyFlashcard, now: Date = new Date()): boolean {
  if (!canAutoReview(flashcard)) return false;
  return new Date(flashcard.fsrs.due).getTime() <= now.getTime();
}

export function getDueCards(
  cards: StudyFlashcard[],
  now: Date = new Date(),
  subjectFilter?: NursingSubject | '全部'
): StudyFlashcard[] {
  return cards
    .filter((c) => {
      if (subjectFilter && subjectFilter !== '全部' && !cardMatchesSubject(c, subjectFilter)) {
        return false;
      }
      return isCardDue(c, now);
    })
    .sort((a, b) => {
      // Prioritize relearn-flagged / lapsed / learning cards before brand-new cards
      const aPriority =
        a.externalMeta?.needsRelearn || a.fsrs.lapses > 0 ? 0 : a.fsrs.reps > 0 ? 1 : 2;
      const bPriority =
        b.externalMeta?.needsRelearn || b.fsrs.lapses > 0 ? 0 : b.fsrs.reps > 0 ? 1 : 2;
      if (aPriority !== bPriority) return aPriority - bPriority;
      return new Date(a.fsrs.due).getTime() - new Date(b.fsrs.due).getTime();
    });
}

export interface SubjectMasteryStat {
  subject: NursingSubject;
  totalCards: number;
  dueCards: number;
  masteredCards: number;
  lapseCount: number;
  masteryPercent: number;
}

export function computeSubjectMastery(
  cards: StudyFlashcard[],
  now: Date = new Date()
): SubjectMasteryStat[] {
  return NURSING_SUBJECTS.map((subject) => {
    const subCards = cards.filter(
      (c) => cardMatchesSubject(c, subject) && !c.suspended && !isFlashcardRevoked(c)
    );
    const totalCards = subCards.length;
    const dueCards = subCards.filter((c) => isCardDue(c, now)).length;
    // Considered mastered when FSRS stability >= 3 days or scheduled_days >= 3, state is Review, AND not awaiting relearn
    const masteredCards = subCards.filter(
      (c) =>
        !c.externalMeta?.needsRelearn &&
        c.fsrs.state === State.Review &&
        (c.fsrs.stability >= 3 || c.fsrs.scheduled_days >= 3)
    ).length;
    const lapseCount = subCards.reduce((sum, c) => sum + c.fsrs.lapses, 0);
    // Weighted mastery: partial credit for reviewed cards + full credit for stable cards (never full credit if needsRelearn)
    const scoreSum = subCards.reduce((sum, c) => {
      if (c.externalMeta?.needsRelearn) return sum + 0.3;
      if (c.fsrs.state === State.Review && c.fsrs.stability >= 3) return sum + 1;
      if (c.fsrs.reps > 0) return sum + 0.45;
      return sum;
    }, 0);
    const masteryPercent = totalCards === 0 ? 0 : Math.min(100, Math.round((scoreSum / totalCards) * 100));

    return {
      subject,
      totalCards,
      dueCards,
      masteredCards,
      lapseCount,
      masteryPercent,
    };
  });
}
