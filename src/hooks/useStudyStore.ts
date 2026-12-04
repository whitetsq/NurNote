import { useCallback, useEffect, useState } from 'react';
import { SEED_KNOWLEDGE_ENTRIES } from '../data/knowledgeDictionarySeed';
import {
  createSeedFlashcards,
  SEED_CASES,
  SEED_MISTAKES,
  SEED_PODCASTS,
} from '../data/nursingSeed';
import { StudyBackupSchema } from '../schemas/aiSchemas';
import type {
  ActiveReviewSession,
  CardKind,
  ClinicalCase,
  ContentVerificationStatus,
  DailyProgress,
  FsrsRatingKey,
  KnowledgeEntry,
  MicroSessionMinutes,
  MistakeRecord,
  NursingSubject,
  PodcastEpisode,
  ShiftMode,
  StudyFlashcard,
  StudyProfile,
} from '../types/study';
import { createStudyFlashcard, reviewFlashcard } from '../utils/fsrsEngine';
import {
  buildTimedReviewQueue,
  createCardDraftFromEntry,
  findDuplicateCardForEntry,
} from '../utils/knowledgeSearch';
import { getTodayDateKey, updateStreakOnActivity } from '../utils/studyStats';

const STORAGE_KEY = 'hushi_banxue_state_v1';
const CURRENT_SEED_VERSION = 3;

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

export type BackupImportResult =
  | { ok: true; cardCount: number; mistakeCount: number }
  | { ok: false; error: string };

function getDefaultExamDate(): string {
  // Primary nurse exam in China is typically mid-April each year
  const now = new Date();
  const year = now.getMonth() >= 4 ? now.getFullYear() + 1 : now.getFullYear();
  return `${year}-04-18`;
}

function createDefaultState(): PersistedState {
  const todayKey = getTodayDateKey();
  return {
    seededVersion: CURRENT_SEED_VERSION,
    profile: {
      examTrack: 'junior',
      examDate: getDefaultExamDate(),
      shiftMode: 'day',
      streakDays: 0,
      lastActiveDate: '',
      darkMode: false,
      currentCourseSubject: '基础知识',
      currentCourseChapter: '循环系统 · 心力衰竭与用药',
      lastStudiedEntryId: 'ke-digitalis',
    },
    knowledgeEntries: SEED_KNOWLEDGE_ENTRIES.map((entry) => ({ ...entry })),
    cards: createSeedFlashcards(),
    mistakes: SEED_MISTAKES.map((m) => ({
      ...m,
      verificationStatus: m.verificationStatus ?? 'builtin',
    })),
    cases: SEED_CASES.map((c) => ({
      ...c,
      verificationStatus: c.verificationStatus ?? 'builtin',
    })),
    podcasts: SEED_PODCASTS.map((p) => ({
      ...p,
      verificationStatus: p.verificationStatus ?? 'builtin',
    })),
    daily: {
      dateKey: todayKey,
      cardsReviewed: 0,
      casesCompleted: 0,
      mistakesAnalyzed: 0,
      podcastsListened: 0,
    },
    activeSession: null,
  };
}

function loadInitialState(): PersistedState {
  if (typeof window === 'undefined') return createDefaultState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const defaults = createDefaultState();
    const todayKey = getTodayDateKey();

    const daily =
      parsed.daily && parsed.daily.dateKey === todayKey
        ? parsed.daily
        : {
            dateKey: todayKey,
            cardsReviewed: 0,
            casesCompleted: 0,
            mistakesAnalyzed: 0,
            podcastsListened: 0,
          };

    const seedCardMap = new Map(defaults.cards.map((c) => [c.id, c]));

    // Respect user deletions when seededVersion is already up to date;
    // when upgrading from v1/v2 -> v3, enrich existing seed cards with cardKind, knowledgeEntryId, clozeText, comparisonPair
    // without touching user FSRS review history or edits.
    let mergedCards: StudyFlashcard[];
    if (Array.isArray(parsed.cards)) {
      if ((parsed.seededVersion ?? 1) < CURRENT_SEED_VERSION && parsed.cards.length > 0) {
        const enriched = parsed.cards.map((existing) => {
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
        const newSeeds = defaults.cards.filter((c) => !existingIds.has(c.id));
        mergedCards = [...enriched, ...newSeeds];
      } else {
        mergedCards = parsed.cards;
      }
    } else {
      mergedCards = defaults.cards;
    }

    // Merge starter knowledge dictionary entries on upgrade without overwriting user entries/stars
    let mergedKnowledge: KnowledgeEntry[];
    if (Array.isArray(parsed.knowledgeEntries) && parsed.knowledgeEntries.length > 0) {
      if ((parsed.seededVersion ?? 1) < CURRENT_SEED_VERSION) {
        const existingEntryIds = new Set(parsed.knowledgeEntries.map((e) => e.id));
        const missingSeeds = defaults.knowledgeEntries.filter((e) => !existingEntryIds.has(e.id));
        mergedKnowledge = [...parsed.knowledgeEntries, ...missingSeeds];
      } else {
        mergedKnowledge = parsed.knowledgeEntries;
      }
    } else {
      mergedKnowledge = defaults.knowledgeEntries;
    }

    return {
      seededVersion: CURRENT_SEED_VERSION,
      profile: { ...defaults.profile, ...(parsed.profile ?? {}) },
      knowledgeEntries: mergedKnowledge,
      cards: mergedCards,
      mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : defaults.mistakes,
      cases: Array.isArray(parsed.cases) ? parsed.cases : defaults.cases,
      podcasts: Array.isArray(parsed.podcasts) ? parsed.podcasts : defaults.podcasts,
      daily,
      activeSession: parsed.activeSession ?? null,
    };
  } catch {
    return createDefaultState();
  }
}

export function useStudyStore() {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [storageError, setStorageError] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setStorageError(null);
    } catch (err) {
      const detail = err instanceof Error ? err.message : '存储空间不足或浏览器限制';
      setStorageError(
        `本地保存失败（${detail.slice(0, 60)}）。请立即在右上角「设置」中导出 JSON 备份，避免学习记录丢失。`
      );
    }
  }, [state]);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (state.profile.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.profile.darkMode]);

  const dismissStorageError = useCallback(() => {
    setStorageError(null);
  }, []);

  const setShiftMode = useCallback((shiftMode: ShiftMode) => {
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, shiftMode },
    }));
  }, []);

  const setExamDate = useCallback((examDate: string) => {
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, examDate },
    }));
  }, []);

  const toggleDarkMode = useCallback(() => {
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, darkMode: !prev.profile.darkMode },
    }));
  }, []);

  const setCurrentCourseProgress = useCallback((subject: NursingSubject, chapter: string) => {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        currentCourseSubject: subject,
        currentCourseChapter: chapter.trim() || prev.profile.currentCourseChapter,
        lastStudiedAt: new Date().toISOString(),
      },
    }));
  }, []);

  const recordLastStudiedEntry = useCallback((entryId: string) => {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        lastStudiedEntryId: entryId,
        lastStudiedAt: new Date().toISOString(),
      },
    }));
  }, []);

  // === Knowledge Dictionary Actions ===
  const toggleKnowledgeStar = useCallback((entryId: string) => {
    setState((prev) => ({
      ...prev,
      knowledgeEntries: prev.knowledgeEntries.map((entry) =>
        entry.id === entryId ? { ...entry, starred: !entry.starred } : entry
      ),
    }));
  }, []);

  const updateKnowledgeEntry = useCallback(
    (
      entryId: string,
      patch: Partial<
        Pick<
          KnowledgeEntry,
          'title' | 'summary' | 'keyPoints' | 'mnemonic' | 'chapter' | 'subject' | 'aliases'
        >
      >
    ) => {
      setState((prev) => ({
        ...prev,
        knowledgeEntries: prev.knowledgeEntries.map((entry) =>
          entry.id === entryId
            ? {
                ...entry,
                ...patch,
                verificationStatus: 'user-verified',
              }
            : entry
        ),
      }));
    },
    []
  );

  const addKnowledgeEntry = useCallback(
    (
      draft: Omit<KnowledgeEntry, 'id' | 'createdAt' | 'relatedEntryIds'> & {
        relatedEntryIds?: string[];
      }
    ): KnowledgeEntry => {
      const created: KnowledgeEntry = {
        ...draft,
        id: `ke-user-${Date.now()}`,
        relatedEntryIds: draft.relatedEntryIds ?? [],
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        knowledgeEntries: [created, ...prev.knowledgeEntries],
        profile: {
          ...prev.profile,
          lastStudiedEntryId: created.id,
          lastStudiedAt: created.createdAt,
        },
      }));
      return created;
    },
    []
  );

  const addCardFromKnowledgeEntry = useCallback(
    (
      entry: KnowledgeEntry,
      cardKind: CardKind = 'concept'
    ): { added: boolean; duplicateCardId?: string; createdCard?: StudyFlashcard } => {
      const existing = findDuplicateCardForEntry(state.cards, entry.id, cardKind);
      if (existing) {
        return { added: false, duplicateCardId: existing.id };
      }

      const now = new Date();
      const draft = createCardDraftFromEntry(entry, cardKind);
      const created = createStudyFlashcard(
        {
          ...draft,
          id: `fc-ke-${now.getTime()}`,
          source: 'dictionary',
          verificationStatus:
            entry.verificationStatus === 'builtin' ? 'builtin' : 'user-verified',
        },
        now
      );

      setState((prev) => {
        // Double-check against latest state inside updater
        if (findDuplicateCardForEntry(prev.cards, entry.id, cardKind)) {
          return prev;
        }
        return {
          ...prev,
          cards: [created, ...prev.cards],
        };
      });

      return { added: true, createdCard: created };
    },
    [state.cards]
  );

  // === Timed Micro-Session Actions ===
  const startTimedSession = useCallback(
    (durationMin: MicroSessionMinutes): ActiveReviewSession | null => {
      const now = new Date();
      const queue = buildTimedReviewQueue(state.cards, durationMin, now);
      if (queue.length === 0) return null;
      const session: ActiveReviewSession = {
        durationMin,
        cardIds: queue.map((c) => c.id),
        completedIds: [],
        startedAt: now.toISOString(),
      };
      setState((prev) => ({
        ...prev,
        activeSession: session,
      }));
      return session;
    },
    [state.cards]
  );

  const clearActiveSession = useCallback(() => {
    setState((prev) => ({
      ...prev,
      activeSession: null,
    }));
  }, []);

  // === Flashcard FSRS Actions ===
  const recordCardReview = useCallback((cardId: string, rating: FsrsRatingKey) => {
    const now = new Date();
    const todayKey = getTodayDateKey(now);
    setState((prev) => {
      const updatedCards = prev.cards.map((c) =>
        c.id === cardId ? reviewFlashcard(c, rating, now) : c
      );
      const streakUpdate = updateStreakOnActivity(
        prev.profile.streakDays,
        prev.profile.lastActiveDate,
        todayKey
      );

      let nextSession = prev.activeSession ?? null;
      if (nextSession && nextSession.cardIds.includes(cardId)) {
        const completedSet = new Set(nextSession.completedIds);
        // Only mark complete in this micro-session if not rated 'Again' (re-test forgotten cards)
        if (rating !== 'Again') {
          completedSet.add(cardId);
        }
        const nextCompleted = Array.from(completedSet);
        nextSession =
          nextCompleted.length >= nextSession.cardIds.length
            ? null
            : {
                ...nextSession,
                completedIds: nextCompleted,
              };
      }

      return {
        ...prev,
        cards: updatedCards,
        activeSession: nextSession,
        profile: { ...prev.profile, ...streakUpdate },
        daily: {
          ...prev.daily,
          dateKey: todayKey,
          cardsReviewed: prev.daily.cardsReviewed + 1,
        },
      };
    });
  }, []);

  const toggleCardStar = useCallback((cardId: string) => {
    setState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) => (c.id === cardId ? { ...c, starred: !c.starred } : c)),
    }));
  }, []);

  const verifyFlashcard = useCallback((cardId: string) => {
    setState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) =>
        c.id === cardId ? { ...c, verificationStatus: 'user-verified' } : c
      ),
    }));
  }, []);

  const updateFlashcard = useCallback(
    (
      cardId: string,
      patch: Partial<Pick<StudyFlashcard, 'front' | 'back' | 'mnemonic' | 'linkNote'>>
    ) => {
      setState((prev) => ({
        ...prev,
        cards: prev.cards.map((c) =>
          c.id === cardId
            ? {
                ...c,
                ...patch,
                verificationStatus: 'user-verified',
              }
            : c
        ),
      }));
    },
    []
  );

  const addFlashcards = useCallback(
    (
      newCards: Array<{
        subject: NursingSubject;
        chapter: string;
        cardKind?: CardKind;
        knowledgeEntryId?: string;
        front: string;
        back: string;
        clozeText?: string;
        comparisonPair?: StudyFlashcard['comparisonPair'];
        mnemonic: string;
        linkNote: string;
        source?: StudyFlashcard['source'];
        verificationStatus?: ContentVerificationStatus;
      }>
    ) => {
      const now = new Date();
      const created = newCards.map((item, idx) =>
        createStudyFlashcard(
          {
            ...item,
            id: `fc-${now.getTime()}-${idx}`,
            verificationStatus: item.verificationStatus ?? 'user-verified',
          },
          new Date(now.getTime() + idx)
        )
      );
      setState((prev) => ({
        ...prev,
        cards: [...created, ...prev.cards],
      }));
      return created;
    },
    []
  );

  const addMistake = useCallback(
    (record: Omit<MistakeRecord, 'id' | 'createdAt' | 'mastered' | 'addedToDeck'>) => {
      const now = new Date();
      const todayKey = getTodayDateKey(now);
      const created: MistakeRecord = {
        ...record,
        verificationStatus: record.verificationStatus ?? 'ai-unverified',
        id: `mk-${now.getTime()}`,
        mastered: false,
        addedToDeck: false,
        createdAt: now.toISOString(),
      };
      setState((prev) => {
        const streakUpdate = updateStreakOnActivity(
          prev.profile.streakDays,
          prev.profile.lastActiveDate,
          todayKey
        );
        return {
          ...prev,
          mistakes: [created, ...prev.mistakes],
          profile: { ...prev.profile, ...streakUpdate },
          daily: {
            ...prev.daily,
            dateKey: todayKey,
            mistakesAnalyzed: prev.daily.mistakesAnalyzed + 1,
          },
        };
      });
      return created;
    },
    []
  );

  const convertMistakeToCard = useCallback((mistakeId: string) => {
    const now = new Date();
    setState((prev) => {
      const target = prev.mistakes.find((m) => m.id === mistakeId);
      if (!target || target.addedToDeck) return prev;
      const newCard = createStudyFlashcard(
        {
          id: `fc-mk-${now.getTime()}`,
          subject: target.subject,
          chapter: target.chapter,
          cardKind: 'concept',
          knowledgeEntryId: target.knowledgeEntryId,
          front: target.flashcardFront || target.title,
          back: target.flashcardBack || target.correctAnswer,
          mnemonic: target.mnemonic,
          linkNote: `基础：${target.fourSubjectLink.basic}｜实践：${target.fourSubjectLink.practice}`,
          source: 'mistake',
          verificationStatus: 'user-verified',
        },
        now
      );
      return {
        ...prev,
        cards: [newCard, ...prev.cards],
        mistakes: prev.mistakes.map((m) =>
          m.id === mistakeId
            ? {
                ...m,
                addedToDeck: true,
                verificationStatus:
                  m.verificationStatus === 'builtin' ? 'builtin' : 'user-verified',
              }
            : m
        ),
      };
    });
  }, []);

  const toggleMistakeMastered = useCallback((mistakeId: string) => {
    setState((prev) => ({
      ...prev,
      mistakes: prev.mistakes.map((m) =>
        m.id === mistakeId ? { ...m, mastered: !m.mastered } : m
      ),
    }));
  }, []);

  const deleteMistake = useCallback((mistakeId: string) => {
    setState((prev) => ({
      ...prev,
      mistakes: prev.mistakes.filter((m) => m.id !== mistakeId),
    }));
  }, []);

  const addCase = useCallback((newCase: Omit<ClinicalCase, 'id' | 'source'>) => {
    const created: ClinicalCase = {
      ...newCase,
      id: `case-${Date.now()}`,
      source: 'ai',
      verificationStatus: 'ai-unverified',
      questions: newCase.questions.map((q, idx) => ({
        ...q,
        id: q.id || `q-${Date.now()}-${idx}`,
      })),
    };
    setState((prev) => ({
      ...prev,
      cases: [created, ...prev.cases],
    }));
    return created;
  }, []);

  const recordCaseCompleted = useCallback(() => {
    const todayKey = getTodayDateKey();
    setState((prev) => {
      const streakUpdate = updateStreakOnActivity(
        prev.profile.streakDays,
        prev.profile.lastActiveDate,
        todayKey
      );
      return {
        ...prev,
        profile: { ...prev.profile, ...streakUpdate },
        daily: {
          ...prev.daily,
          dateKey: todayKey,
          casesCompleted: prev.daily.casesCompleted + 1,
        },
      };
    });
  }, []);

  const addPodcast = useCallback((episode: Omit<PodcastEpisode, 'id' | 'source'>) => {
    const created: PodcastEpisode = {
      ...episode,
      id: `pod-${Date.now()}`,
      source: 'ai',
      verificationStatus: 'ai-unverified',
    };
    setState((prev) => ({
      ...prev,
      podcasts: [created, ...prev.podcasts],
    }));
    return created;
  }, []);

  const recordPodcastListened = useCallback((episodeId: string) => {
    const todayKey = getTodayDateKey();
    setState((prev) => {
      const already = prev.podcasts.find((p) => p.id === episodeId)?.listened;
      const streakUpdate = updateStreakOnActivity(
        prev.profile.streakDays,
        prev.profile.lastActiveDate,
        todayKey
      );
      return {
        ...prev,
        podcasts: prev.podcasts.map((p) =>
          p.id === episodeId ? { ...p, listened: true } : p
        ),
        profile: { ...prev.profile, ...streakUpdate },
        daily: {
          ...prev.daily,
          dateKey: todayKey,
          podcastsListened: already
            ? prev.daily.podcastsListened
            : prev.daily.podcastsListened + 1,
        },
      };
    });
  }, []);

  const exportBackupJson = useCallback((): string => {
    const payload = {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      data: {
        profile: state.profile,
        knowledgeEntries: state.knowledgeEntries,
        cards: state.cards,
        mistakes: state.mistakes,
        cases: state.cases,
        podcasts: state.podcasts,
        daily: state.daily,
      },
    };
    return JSON.stringify(payload, null, 2);
  }, [state]);

  const importBackupJson = useCallback((rawText: string): BackupImportResult => {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return { ok: false, error: '文件不是有效的 JSON 格式，请检查是否选错备份文件。' };
    }

    const validated = StudyBackupSchema.safeParse(parsedJson);
    if (!validated.success) {
      return {
        ok: false,
        error: '备份文件结构校验未通过，请导入由「护小记」导出的标准备份 JSON。',
      };
    }

    const { data } = validated.data;
    const defaults = createDefaultState();
    setState({
      seededVersion: CURRENT_SEED_VERSION,
      profile: { ...defaults.profile, ...data.profile },
      knowledgeEntries:
        Array.isArray(data.knowledgeEntries) && data.knowledgeEntries.length > 0
          ? (data.knowledgeEntries as unknown as KnowledgeEntry[])
          : defaults.knowledgeEntries,
      cards: data.cards as StudyFlashcard[],
      mistakes: data.mistakes as unknown as MistakeRecord[],
      cases: data.cases as unknown as ClinicalCase[],
      podcasts: data.podcasts as unknown as PodcastEpisode[],
      daily: data.daily,
      activeSession: null,
    });

    return {
      ok: true,
      cardCount: data.cards.length,
      mistakeCount: data.mistakes.length,
    };
  }, []);

  return {
    ...state,
    storageError,
    dismissStorageError,
    setShiftMode,
    setExamDate,
    toggleDarkMode,
    setCurrentCourseProgress,
    recordLastStudiedEntry,
    toggleKnowledgeStar,
    updateKnowledgeEntry,
    addKnowledgeEntry,
    addCardFromKnowledgeEntry,
    startTimedSession,
    clearActiveSession,
    recordCardReview,
    toggleCardStar,
    verifyFlashcard,
    updateFlashcard,
    addFlashcards,
    addMistake,
    convertMistakeToCard,
    toggleMistakeMastered,
    deleteMistake,
    addCase,
    recordCaseCompleted,
    addPodcast,
    recordPodcastListened,
    exportBackupJson,
    importBackupJson,
  };
}
