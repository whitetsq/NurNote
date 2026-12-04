import { useCallback, useEffect, useState } from 'react';
import {
  createSeedFlashcards,
  SEED_CASES,
  SEED_MISTAKES,
  SEED_PODCASTS,
} from '../data/nursingSeed';
import { StudyBackupSchema } from '../schemas/aiSchemas';
import type {
  ClinicalCase,
  ContentVerificationStatus,
  DailyProgress,
  FsrsRatingKey,
  MistakeRecord,
  NursingSubject,
  PodcastEpisode,
  ShiftMode,
  StudyFlashcard,
  StudyProfile,
} from '../types/study';
import { createStudyFlashcard, reviewFlashcard } from '../utils/fsrsEngine';
import { getTodayDateKey, updateStreakOnActivity } from '../utils/studyStats';

const STORAGE_KEY = 'hushi_banxue_state_v1';
const CURRENT_SEED_VERSION = 2;

export interface PersistedState {
  seededVersion?: number;
  profile: StudyProfile;
  cards: StudyFlashcard[];
  mistakes: MistakeRecord[];
  cases: ClinicalCase[];
  podcasts: PodcastEpisode[];
  daily: DailyProgress;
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
    },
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

    // Respect user deletions when seededVersion is already up to date;
    // only merge brand-new seed cards on first upgrade from legacy storage.
    let mergedCards: StudyFlashcard[];
    if (Array.isArray(parsed.cards)) {
      if ((parsed.seededVersion ?? 1) < CURRENT_SEED_VERSION && parsed.cards.length > 0) {
        const existingIds = new Set(parsed.cards.map((c) => c.id));
        const newSeeds = defaults.cards.filter((c) => !existingIds.has(c.id));
        mergedCards = [...parsed.cards, ...newSeeds];
      } else {
        mergedCards = parsed.cards;
      }
    } else {
      mergedCards = defaults.cards;
    }

    return {
      seededVersion: CURRENT_SEED_VERSION,
      profile: { ...defaults.profile, ...(parsed.profile ?? {}) },
      cards: mergedCards,
      mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : defaults.mistakes,
      cases: Array.isArray(parsed.cases) ? parsed.cases : defaults.cases,
      podcasts: Array.isArray(parsed.podcasts) ? parsed.podcasts : defaults.podcasts,
      daily,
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
      return {
        ...prev,
        cards: updatedCards,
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
        front: string;
        back: string;
        mnemonic: string;
        linkNote: string;
        source?: 'mistake' | 'notes';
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
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      data: {
        profile: state.profile,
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
    setState({
      seededVersion: CURRENT_SEED_VERSION,
      profile: data.profile,
      cards: data.cards as StudyFlashcard[],
      mistakes: data.mistakes as unknown as MistakeRecord[],
      cases: data.cases as unknown as ClinicalCase[],
      podcasts: data.podcasts as unknown as PodcastEpisode[],
      daily: data.daily,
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
