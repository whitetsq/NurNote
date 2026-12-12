import type {
  ActiveReviewSession,
  ClinicalCase,
  DailyProgress,
  ExternalKnowledgeStore,
  FsrsRatingKey,
  KnowledgeEntry,
  MistakeRecord,
  PodcastEpisode,
  StudyFlashcard,
  StudyProfile,
} from '../types/study';
import { PersistedStateSchema } from '../schemas/aiSchemas';
import {
  createEmptyExternalKnowledgeStore,
  derivePackageSeries,
  EXTERNAL_CARD_ID_PREFIX,
  makeNamespacedExternalCardId,
} from './externalKnowledge';
import { getTodayDateKey } from './studyStats';

export const STORAGE_KEY = 'hushi_banxue_state_v1';
export const CORRUPT_BACKUP_KEY = 'hushi_banxue_corrupt_backup_v1';
export const CURRENT_SEED_VERSION = 6;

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
  externalKnowledge?: ExternalKnowledgeStore;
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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Validates that raw pre-migration fields do not contain structurally broken items
 * (such as `{}` placeholders inside cards/knowledgeEntries) before running migration.
 */
function assertRawPersistedShape(candidate: Record<string, unknown>): void {
  if (candidate.profile !== undefined && !isPlainRecord(candidate.profile)) {
    throw new Error('profile field is malformed');
  }
  if (candidate.daily !== undefined && !isPlainRecord(candidate.daily)) {
    throw new Error('daily field is malformed');
  }
  if (candidate.cards !== undefined) {
    if (!Array.isArray(candidate.cards)) {
      throw new Error('cards field is not an array');
    }
    for (const item of candidate.cards) {
      if (
        !isPlainRecord(item) ||
        typeof item.id !== 'string' ||
        !item.id.trim() ||
        typeof item.front !== 'string' ||
        !item.front.trim() ||
        typeof item.back !== 'string' ||
        !item.back.trim() ||
        !isPlainRecord(item.fsrs)
      ) {
        throw new Error('cards array contains malformed item');
      }
    }
  }
  if (candidate.knowledgeEntries !== undefined) {
    if (!Array.isArray(candidate.knowledgeEntries)) {
      throw new Error('knowledgeEntries field is not an array');
    }
    for (const item of candidate.knowledgeEntries) {
      if (
        !isPlainRecord(item) ||
        typeof item.id !== 'string' ||
        !item.id.trim() ||
        typeof item.title !== 'string' ||
        !item.title.trim() ||
        typeof item.summary !== 'string' ||
        !item.summary.trim()
      ) {
        throw new Error('knowledgeEntries array contains malformed item');
      }
    }
  }
  for (const key of ['mistakes', 'cases', 'podcasts'] as const) {
    const arr = candidate[key];
    if (arr !== undefined) {
      if (!Array.isArray(arr)) {
        throw new Error(`${key} field is not an array`);
      }
      for (const item of arr) {
        if (!isPlainRecord(item) || typeof item.id !== 'string' || !item.id.trim()) {
          throw new Error(`${key} array contains malformed item`);
        }
      }
    }
  }
}

/**
 * Unified state migration used by BOTH localStorage startup AND JSON backup import.
 * Ensures old v1/v2/v3/v4 data receives card-kind enrichment, knowledge links, and updated builtin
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

  // Normalize legacy non-namespaced external-pack cards (`<rawId>` -> `ext::<rawId>`)
  // while strictly preserving FSRS history, stars, pauses, activeSession links, and feedback matches.
  const legacyExternalIdRemap = new Map<string, string>();
  const existingNamespacedExternalIds = new Set(
    mergedCards
      .filter((c) => c.source === 'external-pack' && c.id.startsWith(EXTERNAL_CARD_ID_PREFIX))
      .map((c) => c.id)
  );
  const dedupedCards: StudyFlashcard[] = [];
  for (const card of mergedCards) {
    if (card.source === 'external-pack' && !card.id.startsWith(EXTERNAL_CARD_ID_PREFIX)) {
      const rawId = card.externalMeta?.externalCardId ?? card.id;
      const namespacedId = makeNamespacedExternalCardId(rawId);
      legacyExternalIdRemap.set(card.id, namespacedId);
      if (existingNamespacedExternalIds.has(namespacedId)) {
        // Deduplicate: skip stale unprefixed duplicate if namespaced card is already present
        continue;
      }
      existingNamespacedExternalIds.add(namespacedId);
      dedupedCards.push({
        ...card,
        id: namespacedId,
        externalMeta: card.externalMeta
          ? {
              ...card.externalMeta,
              externalCardId: rawId,
              packageSeries: derivePackageSeries(
                card.externalMeta.packageId,
                card.externalMeta.packageSeries
              ),
            }
          : undefined,
      });
    } else {
      dedupedCards.push(card);
    }
  }
  mergedCards = dedupedCards;

  const seedEntryMap = new Map(defaults.knowledgeEntries.map((e) => [e.id, e]));
  let mergedKnowledge: KnowledgeEntry[];
  if (Array.isArray(raw.knowledgeEntries) && raw.knowledgeEntries.length > 0) {
    if (fromVersion < CURRENT_SEED_VERSION) {
      // Upgrade builtin (unedited) entries with latest clinical guideline notes & structured sources,
      // while strictly preserving user-verified edits, stars, and custom user entries.
      const upgraded = raw.knowledgeEntries.map((existing) => {
        const seedRef = seedEntryMap.get(existing.id);
        if (!seedRef) return existing;
        if (existing.verificationStatus === 'user-verified') {
          return {
            ...existing,
            clinicalUpdate: existing.clinicalUpdate ?? seedRef.clinicalUpdate,
            suggestedCloze: existing.suggestedCloze ?? seedRef.suggestedCloze,
            medicalSources: existing.medicalSources ?? seedRef.medicalSources,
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

  // Sanitize profile.lastStudiedEntryId if upgrading from an older version where an entry was removed
  const entryIdSet = new Set(mergedKnowledge.map((e) => e.id));
  const mergedProfile: StudyProfile = { ...defaults.profile, ...(raw.profile ?? {}) };
  if (mergedProfile.lastStudiedEntryId && !entryIdSet.has(mergedProfile.lastStudiedEntryId)) {
    mergedProfile.lastStudiedEntryId = undefined;
  }

  // Sanitize activeSession to ensure referenced cardIds exist, are not suspended or revoked, and have no duplicates
  const activeCardIdSet = new Set(
    mergedCards
      .filter(
        (c) =>
          !c.suspended &&
          c.externalMeta?.lifecycleStatus !== 'revoked' &&
          c.externalMeta?.lifecycleStatus !== 'superseded'
      )
      .map((c) => c.id)
  );
  const remapSessionId = (id: string) => legacyExternalIdRemap.get(id) ?? id;
  let safeSession: ActiveReviewSession | null = null;
  if (raw.activeSession && Array.isArray(raw.activeSession.cardIds)) {
    const validCardIds = Array.from(
      new Set(raw.activeSession.cardIds.map(remapSessionId).filter((id) => activeCardIdSet.has(id)))
    );
    const validCardIdSet = new Set(validCardIds);
    const validCompleted = Array.from(
      new Set(
        (raw.activeSession.completedIds ?? [])
          .map(remapSessionId)
          .filter((id) => validCardIdSet.has(id))
      )
    );
    const validRequeued = Array.from(
      new Set(
        (raw.activeSession.requeuedIds ?? [])
          .map(remapSessionId)
          .filter((id) => validCardIdSet.has(id))
      )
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

  const mergedExternalKnowledge: ExternalKnowledgeStore = raw.externalKnowledge
    ? {
        packages: Array.isArray(raw.externalKnowledge.packages)
          ? raw.externalKnowledge.packages.map((p) => ({
              ...p,
              package_series: derivePackageSeries(p.package_id, p.package_series, p.package_family),
            }))
          : [],
        sources: raw.externalKnowledge.sources ?? {},
        facts: Object.fromEntries(
          Object.entries(raw.externalKnowledge.facts ?? {}).map(([k, fact]) => [
            k,
            fact.package_id && !fact.package_series
              ? {
                  ...fact,
                  package_series: derivePackageSeries(fact.package_id, fact.package_series),
                }
              : fact,
          ])
        ),
        feedbacks: Array.isArray(raw.externalKnowledge.feedbacks)
          ? raw.externalKnowledge.feedbacks
          : [],
        ...(raw.externalKnowledge.syllabusNodes
          ? { syllabusNodes: raw.externalKnowledge.syllabusNodes }
          : {}),
        ...(raw.externalKnowledge.questions
          ? { questions: raw.externalKnowledge.questions }
          : {}),
        ...(raw.externalKnowledge.cases ? { cases: raw.externalKnowledge.cases } : {}),
      }
    : defaults.externalKnowledge ?? createEmptyExternalKnowledgeStore();

  return {
    seededVersion: CURRENT_SEED_VERSION,
    profile: mergedProfile,
    knowledgeEntries: mergedKnowledge,
    cards: mergedCards,
    mistakes: Array.isArray(raw.mistakes) ? raw.mistakes : defaults.mistakes,
    cases: Array.isArray(raw.cases) ? raw.cases : defaults.cases,
    podcasts: Array.isArray(raw.podcasts) ? raw.podcasts : defaults.podcasts,
    daily,
    activeSession: safeSession,
    externalKnowledge: mergedExternalKnowledge,
  };
}

/**
 * Safely parse, validate, and migrate a raw persisted JSON string (shared by LocalStorage & IndexedDB).
 */
export function parsePersistedStateRawSafely(
  raw: string | null | undefined,
  defaults: PersistedState,
  todayKey: string = getTodayDateKey()
): SafeLoadResult {
  if (!raw) {
    return { state: defaults, corruptBackupRaw: null };
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainRecord(parsed)) {
      throw new Error('Root state is not an object');
    }

    assertRawPersistedShape(parsed);

    const fromVersion = typeof parsed.seededVersion === 'number' ? parsed.seededVersion : 1;
    if (fromVersion >= CURRENT_SEED_VERSION) {
      const currentCheck = PersistedStateSchema.safeParse(parsed);
      if (!currentCheck.success) {
        throw new Error('Current version persisted state failed schema validation');
      }
    }

    const migrated = migrateStudyState(parsed as Partial<PersistedState>, defaults, todayKey);
    const validated = PersistedStateSchema.safeParse(migrated);
    if (!validated.success) {
      throw new Error('Migrated persisted state failed schema validation');
    }

    return {
      state: migrated,
      corruptBackupRaw: null,
    };
  } catch {
    return {
      state: defaults,
      corruptBackupRaw: raw,
    };
  }
}

/**
 * Safely load persisted state without overwriting corrupted user data.
 * If JSON is corrupt OR structurally invalid (e.g. valid JSON with broken inner objects),
 * copies the raw text into CORRUPT_BACKUP_KEY and signals the UI to pause auto-save until user action.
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

  const res = parsePersistedStateRawSafely(raw, defaults, todayKey);
  if (res.corruptBackupRaw !== null) {
    try {
      storage.setItem(CORRUPT_BACKUP_KEY, res.corruptBackupRaw);
    } catch {
      // Ignore secondary storage error if quota is full
    }
  }
  return res;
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
