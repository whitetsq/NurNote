import type {
  ActiveReviewSession,
  ClinicalCase,
  DailyProgress,
  FsrsRatingKey,
  KnowledgeEntry,
  MistakeRecord,
  PodcastEpisode,
  StudyFlashcard,
  StudyProfile,
} from '../types/study';
import { getTodayDateKey } from './studyStats';

export const STORAGE_KEY = 'hushi_banxue_state_v1';
export const CORRUPT_BACKUP_KEY = 'hushi_banxue_corrupt_backup_v1';
export const CURRENT_SEED_VERSION = 4;

export interface PersistedState {
  seededVersion?: number;
  profile: StudyProfile;
  knowledgeEntries: KnowledgeEntry[];
  cards: StudyFlashcard[];
  mistakes: MistakeRecord[];
  cases: ClinicalCase[];
  podcasts: PodcastEpisode[];
  daily: DailyProgress;
  activeSession?: ActiveReviewSession | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SafeLoadResult {
  state: PersistedState;
  /** Non-null when existing storage JSON was corrupt/unreadable; auto-save must pause until user exports or resets */
  corruptBackupRaw: string | null;
}

/**
 * Unified state migration used by BOTH localStorage startup AND JSON backup import.
 * Ensures old v1/v2/v3 data receives card-kind enrichment, knowledge links, and updated builtin
 * clinical guideline notes without overwriting user FSRS history or user-verified edits.
 */
export function migrateStudyState(
  raw: Partial<PersistedState> | null | undefined,
  defaults: PersistedState,
  todayKey: string = getTodayDateKey()
): PersistedState {
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const fromVersion = typeof raw.seededVersion === 'number' ? raw.seededVersion : 1;

  const daily: DailyProgress =
    raw.daily && raw.daily.dateKey === todayKey
      ? raw.daily
      : {
          dateKey: todayKey,
          cardsReviewed: 0,
          casesCompleted: 0,
          mistakesAnalyzed: 0,
          podcastsListened: 0,
        };

  const seedCardMap = new Map(defaults.cards.map((c) => [c.id, c]));

  let mergedCards: StudyFlashcard[];
  if (Array.isArray(raw.cards)) {
    if (fromVersion < CURRENT_SEED_VERSION && raw.cards.length > 0) {
      const enriched = raw.cards.map((existing) => {
        const seedRef = seedCardMap.get(existing.id);
        if (!seedRef) return existing;
        return {
          ...existing,
          cardKind: existing.cardKind ?? seedRef.cardKind,
          knowledgeEntryId: existing.knowledgeEntryId ?? seedRef.knowledgeEntryId,
          clozeText: existing.clozeText ?? seedRef.clozeText,
          comparisonPair: existing.comparisonPair ?? seedRef.comparisonPair,
        };
      });
      const existingIds = new Set(enriched.map((c) => c.id));
      // Add new seed cards only when upgrading from pre-v3 (respect user deletions on v3+)
      const newSeeds =
        fromVersion < 3 ? defaults.cards.filter((c) => !existingIds.has(c.id)) : [];
      mergedCards = [...enriched, ...newSeeds];
    } else {
      mergedCards = raw.cards;
    }
  } else {
    mergedCards = defaults.cards;
  }

  const seedEntryMap = new Map(defaults.knowledgeEntries.map((e) => [e.id, e]));
  let mergedKnowledge: KnowledgeEntry[];
  if (Array.isArray(raw.knowledgeEntries) && raw.knowledgeEntries.length > 0) {
    if (fromVersion < CURRENT_SEED_VERSION) {
      // Upgrade builtin (unedited) entries with latest clinical guideline notes & structured comparison rows,
      // while strictly preserving user-verified edits, stars, and custom user entries.
      const upgraded = raw.knowledgeEntries.map((existing) => {
        const seedRef = seedEntryMap.get(existing.id);
        if (!seedRef) return existing;
        if (existing.verificationStatus === 'user-verified') {
          return {
            ...existing,
            clinicalUpdate: existing.clinicalUpdate ?? seedRef.clinicalUpdate,
            suggestedCloze: existing.suggestedCloze ?? seedRef.suggestedCloze,
          };
        }
        return {
          ...seedRef,
          starred: existing.starred ?? seedRef.starred,
        };
      });
      const existingEntryIds = new Set(upgraded.map((e) => e.id));
      const missingSeeds = defaults.knowledgeEntries.filter((e) => !existingEntryIds.has(e.id));
      mergedKnowledge = [...upgraded, ...missingSeeds];
    } else {
      mergedKnowledge = raw.knowledgeEntries;
    }
  } else {
    mergedKnowledge = defaults.knowledgeEntries;
  }

  // Sanitize activeSession to ensure referenced cardIds still exist
  const cardIdSet = new Set(mergedCards.map((c) => c.id));
  let safeSession: ActiveReviewSession | null = null;
  if (raw.activeSession && Array.isArray(raw.activeSession.cardIds)) {
    const validCardIds = raw.activeSession.cardIds.filter((id) => cardIdSet.has(id));
    const validCompleted = (raw.activeSession.completedIds ?? []).filter((id) =>
      validCardIds.includes(id)
    );
    const validRequeued = (raw.activeSession.requeuedIds ?? []).filter((id) =>
      validCardIds.includes(id)
    );
    if (validCardIds.length > 0 && validCompleted.length < validCardIds.length) {
      safeSession = {
        durationMin: raw.activeSession.durationMin,
        cardIds: validCardIds,
        completedIds: validCompleted,
        requeuedIds: validRequeued,
        startedAt: raw.activeSession.startedAt,
      };
    }
  }

  return {
    seededVersion: CURRENT_SEED_VERSION,
    profile: { ...defaults.profile, ...(raw.profile ?? {}) },
    knowledgeEntries: mergedKnowledge,
    cards: mergedCards,
    mistakes: Array.isArray(raw.mistakes) ? raw.mistakes : defaults.mistakes,
    cases: Array.isArray(raw.cases) ? raw.cases : defaults.cases,
    podcasts: Array.isArray(raw.podcasts) ? raw.podcasts : defaults.podcasts,
    daily,
    activeSession: safeSession,
  };
}

/**
 * Safely load persisted state without overwriting corrupted user data.
 * If JSON is corrupt or structurally broken, copies the raw text into CORRUPT_BACKUP_KEY
 * and signals the UI to let the user export/recover before any writeback occurs.
 */
export function loadPersistedStateSafely(
  storage: StorageLike | null,
  defaults: PersistedState,
  todayKey: string = getTodayDateKey()
): SafeLoadResult {
  if (!storage) {
    return { state: defaults, corruptBackupRaw: null };
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { state: defaults, corruptBackupRaw: null };
  }

  if (!raw) {
    return { state: defaults, corruptBackupRaw: null };
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Root state is not an object');
    }
    const candidate = parsed as Partial<PersistedState>;
    // Basic sanity check: if cards/knowledgeEntries exist, they must be arrays
    if (
      (candidate.cards !== undefined && !Array.isArray(candidate.cards)) ||
      (candidate.knowledgeEntries !== undefined && !Array.isArray(candidate.knowledgeEntries))
    ) {
      throw new Error('Core study arrays are malformed');
    }
    return {
      state: migrateStudyState(candidate, defaults, todayKey),
      corruptBackupRaw: null,
    };
  } catch {
    try {
      storage.setItem(CORRUPT_BACKUP_KEY, raw);
    } catch {
      // Ignore secondary storage error if quota is full
    }
    return {
      state: defaults,
      corruptBackupRaw: raw,
    };
  }
}

/**
 * Advance a timed micro-review session cleanly on card rating:
 * - Hard/Good/Easy: marks card completed in this session.
 * - First 'Again' on a card: moves the card to the tail of cardIds and records it in requeuedIds
 *   so the user moves to the next card immediately and sees it once more at the end.
 * - Second 'Again' on an already-requeued card: completes its slot in this session and hands
 *   scheduling off to FSRS (preventing infinite loops on one stubborn card).
 */
export function advanceMicroSession(
  session: ActiveReviewSession | null | undefined,
  cardId: string,
  rating: FsrsRatingKey
): ActiveReviewSession | null {
  if (!session || !session.cardIds.includes(cardId)) {
    return session ?? null;
  }

  const completedSet = new Set(session.completedIds);
  const requeuedSet = new Set(session.requeuedIds ?? []);
  let nextCardIds = [...session.cardIds];

  if (rating === 'Again') {
    if (!requeuedSet.has(cardId)) {
      requeuedSet.add(cardId);
      // Move forgotten card to the tail of the session queue so next card appears immediately
      nextCardIds = [...nextCardIds.filter((id) => id !== cardId), cardId];
    } else {
      // Already re-tested once in this micro-session: finish its slot and defer to FSRS
      completedSet.add(cardId);
    }
  } else {
    completedSet.add(cardId);
  }

  const nextCompleted = Array.from(completedSet);
  if (nextCompleted.length >= nextCardIds.length) {
    return null;
  }

  return {
    ...session,
    cardIds: nextCardIds,
    completedIds: nextCompleted,
    requeuedIds: Array.from(requeuedSet),
  };
}
