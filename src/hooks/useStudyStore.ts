import { useCallback, useEffect, useState } from 'react';
import {
  createSeedFlashcards,
  SEED_CASES,
  SEED_MISTAKES,
  SEED_PODCASTS,
} from '../data/nursingSeed';
import type {
  ClinicalCase,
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

interface PersistedState {
  profile: StudyProfile;
  cards: StudyFlashcard[];
  mistakes: MistakeRecord[];
  cases: ClinicalCase[];
  podcasts: PodcastEpisode[];
  daily: DailyProgress;
}

function getDefaultExamDate(): string {
  // Primary nurse exam in China is typically mid-April each year
  const now = new Date();
  const year = now.getMonth() >= 4 ? now.getFullYear() + 1 : now.getFullYear();
  return `${year}-04-18`;
}

function createDefaultState(): PersistedState {
  const todayKey = getTodayDateKey();
  return {
    profile: {
      examTrack: 'junior',
      examDate: getDefaultExamDate(),
      shiftMode: 'day',
      streakDays: 3,
      lastActiveDate: todayKey,
      darkMode: false,
    },
    cards: createSeedFlashcards(),
    mistakes: SEED_MISTAKES,
    cases: SEED_CASES,
    podcasts: SEED_PODCASTS,
    daily: {
      dateKey: todayKey,
      cardsReviewed: 2,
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

    // Merge newly added seed cards without overwriting existing review progress
    let mergedCards = defaults.cards;
    if (Array.isArray(parsed.cards) && parsed.cards.length > 0) {
      const existingIds = new Set(parsed.cards.map((c) => c.id));
      const newSeeds = defaults.cards.filter((c) => !existingIds.has(c.id));
      mergedCards = [...parsed.cards, ...newSeeds];
    }

    return {
      profile: { ...defaults.profile, ...(parsed.profile ?? {}) },
      cards: mergedCards,
      mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : defaults.mistakes,
      cases: Array.isArray(parsed.cases) && parsed.cases.length > 0 ? parsed.cases : defaults.cases,
      podcasts:
        Array.isArray(parsed.podcasts) && parsed.podcasts.length > 0
          ? parsed.podcasts
          : defaults.podcasts,
      daily,
    };
  } catch {
    return createDefaultState();
  }
}

export function useStudyStore() {
  const [state, setState] = useState<PersistedState>(loadInitialState);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully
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
      }>
    ) => {
      const now = new Date();
      const created = newCards.map((item, idx) =>
        createStudyFlashcard(
          {
            ...item,
            id: `fc-${now.getTime()}-${idx}`,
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

  const addMistake = useCallback((record: Omit<MistakeRecord, 'id' | 'createdAt' | 'mastered' | 'addedToDeck'>) => {
    const now = new Date();
    const todayKey = getTodayDateKey(now);
    const created: MistakeRecord = {
      ...record,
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
  }, []);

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
        },
        now
      );
      return {
        ...prev,
        cards: [newCard, ...prev.cards],
        mistakes: prev.mistakes.map((m) =>
          m.id === mistakeId ? { ...m, addedToDeck: true } : m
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

  return {
    ...state,
    setShiftMode,
    setExamDate,
    toggleDarkMode,
    recordCardReview,
    toggleCardStar,
    addFlashcards,
    addMistake,
    convertMistakeToCard,
    toggleMistakeMastered,
    deleteMistake,
    addCase,
    recordCaseCompleted,
    addPodcast,
    recordPodcastListened,
  };
}
