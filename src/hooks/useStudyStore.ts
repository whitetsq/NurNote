import { useCallback, useEffect, useRef, useState } from 'react';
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
  FsrsRatingKey,
  KnowledgeEntry,
  MicroSessionMinutes,
  MistakeRecord,
  NursingSubject,
  PodcastEpisode,
  ShiftMode,
  StudyFlashcard,
} from '../types/study';
import {
  applyBundledKnowledgePackage,
  type BundledKnowledgeBootstrapStatus,
} from '../utils/bundledKnowledge';
import {
  buildFeedbackExportPayload,
  createEmptyExternalKnowledgeStore,
  createKnowledgeFeedbackRecord,
  isCardRevoked,
  mergeExternalKnowledgePackage,
  parseExternalKnowledgePackage,
  type ExternalImportErrorCode,
  type ExternalPackageMergeSummary,
} from '../utils/externalKnowledge';
import { createStudyFlashcard, reviewFlashcard } from '../utils/fsrsEngine';
import { createBrowserStudyStorageAdapter } from '../utils/indexedDbStorage';
import { loadBundledKnowledgeRaw } from '../utils/loadBundledKnowledge';
import {
  buildTimedReviewQueue,
  createCardDraftFromEntry,
  findDuplicateCardForEntry,
} from '../utils/knowledgeSearch';
import {
  advanceMicroSession,
  CURRENT_SEED_VERSION,
  loadPersistedStateSafely,
  migrateStudyState,
  parsePersistedStateRawSafely,
  type PersistedState,
} from '../utils/studyMigration';
import type { StorageUsageSnapshot } from '../utils/studyStorage';
import { dailyForDate, getTodayDateKey, updateStreakOnActivity } from '../utils/studyStats';

export type { PersistedState, ExternalPackageMergeSummary, StorageUsageSnapshot };

export type BackupImportResult =
  | { ok: true; cardCount: number; mistakeCount: number }
  | { ok: false; error: string };

export type ExternalPackageImportResult =
  | { ok: true; summary: ExternalPackageMergeSummary }
  | { ok: false; code?: ExternalImportErrorCode; error: string };

export type FeedbackSubmitResult =
  | { ok: true; feedbackId: string; cardPaused: boolean }
  | { ok: false; error: string };

export function createDefaultState(): PersistedState {
  const todayKey = getTodayDateKey();
  return {
    seededVersion: CURRENT_SEED_VERSION,
    profile: {
      examTrack: 'junior',
      examDate: '',
      shiftMode: 'day',
      streakDays: 0,
      lastActiveDate: '',
      darkMode: false,
      currentCourseSubject: '基础知识',
      currentCourseChapter: '循环系统 · 心力衰竭与用药',
      // Intentionally undefined on first run — never fabricate "last studied" history
      lastStudiedEntryId: undefined,
    },
    knowledgeEntries: SEED_KNOWLEDGE_ENTRIES.map((entry) => ({ ...entry })),
    // Private first installs start with the verified deck only. Migration preserves saved cards.
    cards: import.meta.env?.MODE === 'private' ? [] : createSeedFlashcards(),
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
    externalKnowledge: createEmptyExternalKnowledgeStore(),
  };
}

function loadInitialBundle(): { state: PersistedState; corruptBackupRaw: string | null } {
  const defaults = createDefaultState();
  if (typeof window === 'undefined') {
    return { state: defaults, corruptBackupRaw: null };
  }
  return loadPersistedStateSafely(window.localStorage, defaults);
}

export function useStudyStore() {
  const [storageAdapter] = useState(createBrowserStudyStorageAdapter);
  const [initialBundle] = useState(loadInitialBundle);
  const [state, setState] = useState<PersistedState>(initialBundle.state);
  const [corruptBackupRaw, setCorruptBackupRaw] = useState<string | null>(
    initialBundle.corruptBackupRaw
  );
  const [storageError, setStorageError] = useState<string | null>(null);
  const [storageUsage, setStorageUsage] = useState<StorageUsageSnapshot>(() =>
    storageAdapter.measureUsage()
  );
  const [storageHydrated, setStorageHydrated] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [bundledKnowledgeStatus, setBundledKnowledgeStatus] =
    useState<BundledKnowledgeBootstrapStatus>('none');

  const latestStateRef = useRef<PersistedState>(state);
  latestStateRef.current = state;
  const lastCommittedStateRef = useRef<PersistedState | null>(null);

  // Hydrate authoritative study state from IndexedDB on mount (and auto-migrate legacy LocalStorage data),
  // then auto-initialize / incrementally upgrade the built-in private trial knowledge pack if bundled.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let workingState = latestStateRef.current;
      let hasCorruptBackup = initialBundle.corruptBackupRaw !== null;
      let latestUsage = storageAdapter.measureUsage();

      if (storageAdapter.isAsyncHydrationRequired) {
        const hydrated = await storageAdapter.hydrateAsync();
        if (cancelled) return;
        if (!storageAdapter.isAsyncHydrationRequired) {
          throw new Error('无法读取 IndexedDB，请检查浏览器存储权限后重试。');
        }
        latestUsage = hydrated.usage;

        if (hydrated.raw !== null) {
          const parsed = parsePersistedStateRawSafely(hydrated.raw, createDefaultState());
          if (parsed.corruptBackupRaw !== null) {
            await storageAdapter.saveCorruptBackupAsync(parsed.corruptBackupRaw);
            if (cancelled) return;
            hasCorruptBackup = true;
            setCorruptBackupRaw(parsed.corruptBackupRaw);
            workingState = parsed.state;
            setState(parsed.state);
          } else {
            hasCorruptBackup = false;
            workingState = parsed.state;
            lastCommittedStateRef.current = parsed.state;
            latestStateRef.current = parsed.state;
            setCorruptBackupRaw(null);
            setState(parsed.state);
          }
        }
      }

      if (!hasCorruptBackup) {
        const bundledRaw = await loadBundledKnowledgeRaw();
        if (cancelled) return;

        if (bundledRaw) {
          const boot = applyBundledKnowledgePackage(workingState, bundledRaw, new Date());
          if (boot.status === 'error') throw new Error(boot.error || '内置知识库校验或合并失败');
          setBundledKnowledgeStatus(boot.status);
          if (boot.changed) {
            const writeRes = await storageAdapter.saveRawAsync(JSON.stringify(boot.nextState));
            if (cancelled) return;
            latestUsage = writeRes.usage;
            if (writeRes.ok) {
              lastCommittedStateRef.current = boot.nextState;
              latestStateRef.current = boot.nextState;
              setState(boot.nextState);
              setStorageError(null);
            } else {
              throw new Error(writeRes.error);
            }
          }
        }
      }

      setStorageUsage(latestUsage);
      setStorageHydrated(true);
    })().catch((error: unknown) => {
      if (cancelled) return;
      setStartupError(error instanceof Error ? error.message : '知识库加载失败');
    });

    return () => {
      cancelled = true;
    };
  }, [storageAdapter, initialBundle.corruptBackupRaw]);

  // Guard: NEVER overwrite storage automatically before IndexedDB hydration completes
  // or while a corrupt backup awaits user export or reset.
  useEffect(() => {
    if (!storageHydrated) return;
    if (corruptBackupRaw !== null) return;
    if (lastCommittedStateRef.current === state) {
      lastCommittedStateRef.current = null;
      return;
    }

    let cancelled = false;
    const serialized = JSON.stringify(state);
    void storageAdapter.saveRawAsync(serialized).then((writeRes) => {
      if (cancelled) return;
      setStorageUsage(writeRes.usage);
      if (writeRes.ok) {
        setStorageError(null);
      } else {
        setStorageError(writeRes.error);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [state, corruptBackupRaw, storageHydrated, storageAdapter]);

  // A shift can span midnight without a page reload.
  useEffect(() => {
    if (!storageHydrated || corruptBackupRaw !== null) return;
    const refresh = () => {
      const day = getTodayDateKey();
      setState(prev => prev.daily.dateKey === day ? prev : {
        ...prev, daily: dailyForDate(prev.daily, day),
      });
    };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [storageHydrated, corruptBackupRaw]);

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

  const commitRecovery = useCallback(
    async (migrated: PersistedState): Promise<BackupImportResult> => {
      // Restore through the same knowledge upgrade path as cold start, before any write.
      const boot = applyBundledKnowledgePackage(migrated, await loadBundledKnowledgeRaw(), new Date());
      if (boot.status === 'error') {
        return { ok: false, error: boot.error || '备份与当前知识库不兼容，本机数据未改动。' };
      }
      const restored = boot.nextState;
      const writeRes = await storageAdapter.saveRawAsync(JSON.stringify(restored));
      if (!writeRes.ok) {
        setStorageError(writeRes.error);
        return {
          ok: false,
          error: writeRes.error,
        };
      }

      await storageAdapter.clearCorruptBackupAsync();
      setStorageUsage(writeRes.usage);
      setStorageError(null);
      setBundledKnowledgeStatus(boot.status);
      setCorruptBackupRaw(null);
      lastCommittedStateRef.current = restored;
      latestStateRef.current = restored;
      setState(restored);

      return {
        ok: true,
        cardCount: restored.cards.length,
        mistakeCount: restored.mistakes.length,
      };
    },
    [storageAdapter]
  );

  const confirmResetCorruptStorage = useCallback(async () => {
    try {
      const result = await commitRecovery(latestStateRef.current);
      if (!result.ok) setStorageError(result.error);
    } catch {
      setStorageError('重置失败，请检查存储空间和知识库。');
    }
  }, [commitRecovery]);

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
          | 'title'
          | 'summary'
          | 'keyPoints'
          | 'mnemonic'
          | 'chapter'
          | 'subject'
          | 'aliases'
          | 'clinicalUpdate'
          | 'suggestedCloze'
          | 'comparisons'
          | 'sourceRefs'
        >
      >
    ) => {
      const reviewedAt = new Date().toISOString().slice(0, 10);
      setState((prev) => ({
        ...prev,
        knowledgeEntries: prev.knowledgeEntries.map((entry) =>
          entry.id === entryId
            ? {
                ...entry,
                ...patch,
                reviewedAt,
                verificationStatus: 'user-verified',
              }
            : entry
        ),
      }));
    },
    []
  );

  const verifyKnowledgeEntry = useCallback((entryId: string) => {
    const reviewedAt = new Date().toISOString().slice(0, 10);
    setState((prev) => ({
      ...prev,
      knowledgeEntries: prev.knowledgeEntries.map((entry) =>
        entry.id === entryId
          ? { ...entry, reviewedAt, verificationStatus: 'user-verified' }
          : entry
      ),
    }));
  }, []);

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
      // Strictly inherit the dictionary entry's verificationStatus — never escalate ai-unverified to user-verified
      const created = createStudyFlashcard(
        {
          ...draft,
          id: `fc-ke-${now.getTime()}`,
          source: 'dictionary',
          verificationStatus: entry.verificationStatus,
        },
        now
      );

      setState((prev) => {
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
    (durationMin: MicroSessionMinutes, topic?: {section: string; chapter: string}): ActiveReviewSession | null => {
      const now = new Date();
      const pool = topic ? state.cards.filter(card => {
        const path = card.externalMeta?.candidatePath;
        return path?.[0] === topic.section && path[1] === topic.chapter;
      }) : state.cards;
      const queue = buildTimedReviewQueue(pool, durationMin, now);
      if (queue.length === 0) return null;
      const session: ActiveReviewSession = {
        durationMin,
        cardIds: queue.map((c) => c.id),
        completedIds: [],
        requeuedIds: [],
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
      const updatedCards = prev.cards.map((c) => {
        if (c.id !== cardId) return c;
        const reviewed = reviewFlashcard(c, rating, now);
        // Clear `needsRelearn` once the user re-reviews the revised card with Hard/Good/Easy
        if (reviewed.externalMeta?.needsRelearn && rating !== 'Again') {
          return {
            ...reviewed,
            externalMeta: {
              ...reviewed.externalMeta,
              needsRelearn: false,
            },
          };
        }
        return reviewed;
      });
      const daily = dailyForDate(prev.daily, todayKey);
      const streakUpdate = updateStreakOnActivity(
        prev.profile.streakDays,
        prev.profile.lastActiveDate,
        todayKey
      );

      const nextSession = advanceMicroSession(prev.activeSession, cardId, rating);

      return {
        ...prev,
        cards: updatedCards,
        activeSession: nextSession,
        profile: { ...prev.profile, ...streakUpdate },
        daily: {
          ...daily,
          cardsReviewed: daily.cardsReviewed + 1,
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
      cards: prev.cards.map((c) => {
        if (c.id !== cardId) return c;
        // External knowledge pack records remain beta/unverified until upstream medical audit
        if (c.source === 'external-pack') return c;
        return { ...c, verificationStatus: 'user-verified' };
      }),
    }));
  }, []);

  const updateFlashcard = useCallback(
    (
      cardId: string,
      patch: Partial<
        Pick<
          StudyFlashcard,
          'front' | 'back' | 'mnemonic' | 'linkNote' | 'clozeText' | 'comparisonPair'
        >
      >
    ) => {
      setState((prev) => ({
        ...prev,
        cards: prev.cards.map((c) => {
          if (c.id !== cardId) return c;
          // Never mutate original medical content from external knowledge packs
          if (c.source === 'external-pack') return c;
          return {
            ...c,
            ...patch,
            verificationStatus: 'user-verified',
          };
        }),
      }));
    },
    []
  );

  const setCardSuspended = useCallback(
    (cardId: string, suspended: boolean, reason?: string) => {
      const nowIso = new Date().toISOString();
      setState((prev) => {
        const nextCards = prev.cards.map((c) => {
          if (c.id !== cardId) return c;
          // Revoked cards cannot be resumed back into active study
          if (!suspended && isCardRevoked(c)) return c;
          return {
            ...c,
            suspended,
            suspendedReason: suspended ? reason?.trim() || '用户暂停此卡' : undefined,
            suspendedAt: suspended ? nowIso : undefined,
          };
        });

        let nextSession = prev.activeSession ?? null;
        if (suspended && nextSession && nextSession.cardIds.includes(cardId)) {
          const remainingIds = nextSession.cardIds.filter((id) => id !== cardId);
          const remainingCompleted = nextSession.completedIds.filter((id) => id !== cardId);
          const remainingRequeued = (nextSession.requeuedIds ?? []).filter((id) => id !== cardId);
          nextSession =
            remainingIds.length > 0 && remainingCompleted.length < remainingIds.length
              ? {
                  ...nextSession,
                  cardIds: remainingIds,
                  completedIds: remainingCompleted,
                  requeuedIds: remainingRequeued,
                }
              : null;
        }

        return {
          ...prev,
          cards: nextCards,
          activeSession: nextSession,
        };
      });
    },
    []
  );

  const importExternalKnowledgeJson = useCallback(
    async (
      rawText: string,
      installSource: 'manual' | 'controlled-url' = 'manual'
    ): Promise<ExternalPackageImportResult> => {
      const parsed = parseExternalKnowledgePackage(rawText);
      if (!parsed.ok) {
        return { ok: false, code: parsed.code, error: parsed.error };
      }

      const currentState = latestStateRef.current;
      const now = new Date();
      const merged = mergeExternalKnowledgePackage(
        currentState.cards,
        currentState.externalKnowledge,
        parsed.data,
        now,
        {
          verifiedSha256: parsed.computedSha256,
          integrityNote: parsed.integrityNote,
          activeSession: currentState.activeSession,
          installedFrom: installSource,
        }
      );

      if (!merged.ok) {
        return { ok: false, code: merged.code, error: merged.error };
      }

      const nextState: PersistedState = {
        ...currentState,
        cards: merged.nextCards,
        activeSession: merged.nextActiveSession,
        externalKnowledge: merged.nextExternalKnowledge,
      };

      // Atomic transactional write: commit to IndexedDB/storage BEFORE updating React state so failure rolls back cleanly
      if (corruptBackupRaw === null) {
        const writeRes = await storageAdapter.saveRawAsync(JSON.stringify(nextState));
        if (!writeRes.ok) {
          setStorageError(writeRes.error);
          return {
            ok: false,
            code: writeRes.code,
            error: writeRes.error,
          };
        }
        setStorageUsage(writeRes.usage);
        setStorageError(null);
      }

      lastCommittedStateRef.current = nextState;
      latestStateRef.current = nextState;
      setState(nextState);
      return { ok: true, summary: merged.summary };
    },
    [corruptBackupRaw, storageAdapter]
  );

  const submitKnowledgeFeedback = useCallback(
    (input: {
      cardId: string;
      category: string;
      comment: string;
      pauseCard: boolean;
    }): FeedbackSubmitResult => {
      const targetCard = state.cards.find((c) => c.id === input.cardId);
      if (!targetCard) {
        return { ok: false, error: '未找到对应的学习卡片，无法提交反馈。' };
      }
      const linkedFact = targetCard.externalMeta?.factId
        ? state.externalKnowledge?.facts[targetCard.externalMeta.factId]
        : undefined;

      const now = new Date();
      const created = createKnowledgeFeedbackRecord(
        {
          card: targetCard,
          fact: linkedFact,
          category: input.category,
          comment: input.comment,
          pauseCard: input.pauseCard,
        },
        now
      );

      if (!created.ok) {
        return { ok: false, error: created.error };
      }

      const record = created.record;
      setState((prev) => {
        const prevExt = prev.externalKnowledge ?? createEmptyExternalKnowledgeStore();
        const nextCards = input.pauseCard
          ? prev.cards.map((c) =>
              c.id === input.cardId
                ? {
                    ...c,
                    suspended: true,
                    suspendedReason: `${record.category}：${record.comment.slice(0, 80)}`,
                    suspendedAt: record.created_at,
                  }
                : c
            )
          : prev.cards;

        let nextSession = prev.activeSession ?? null;
        if (input.pauseCard && nextSession && nextSession.cardIds.includes(input.cardId)) {
          const remainingIds = nextSession.cardIds.filter((id) => id !== input.cardId);
          const remainingCompleted = nextSession.completedIds.filter((id) => id !== input.cardId);
          const remainingRequeued = (nextSession.requeuedIds ?? []).filter(
            (id) => id !== input.cardId
          );
          nextSession =
            remainingIds.length > 0 && remainingCompleted.length < remainingIds.length
              ? {
                  ...nextSession,
                  cardIds: remainingIds,
                  completedIds: remainingCompleted,
                  requeuedIds: remainingRequeued,
                }
              : null;
        }

        return {
          ...prev,
          cards: nextCards,
          activeSession: nextSession,
          externalKnowledge: {
            ...prevExt,
            feedbacks: [record, ...prevExt.feedbacks],
          },
        };
      });

      return {
        ok: true,
        feedbackId: record.id,
        cardPaused: input.pauseCard,
      };
    },
    [state.cards, state.externalKnowledge]
  );

  const exportFeedbackJson = useCallback(
    (cardIdFilter?: string): string => {
      const ext = state.externalKnowledge ?? createEmptyExternalKnowledgeStore();
      const normalizedFilter = cardIdFilter
        ? cardIdFilter.replace(/^ext::/, '')
        : undefined;
      const items = normalizedFilter
        ? ext.feedbacks.filter(
            (f) => f.card_id === cardIdFilter || f.card_id === normalizedFilter
          )
        : ext.feedbacks;
      const payload = buildFeedbackExportPayload(items, ext);
      return JSON.stringify(payload, null, 2);
    },
    [state.externalKnowledge]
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
        const daily = dailyForDate(prev.daily, todayKey);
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
            ...daily,
            mistakesAnalyzed: daily.mistakesAnalyzed + 1,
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
      // Preserve existing verificationStatus; never silently escalate ai-unverified to user-verified
      const inheritedStatus: ContentVerificationStatus =
        target.verificationStatus ?? 'ai-unverified';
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
          verificationStatus: inheritedStatus,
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
      const daily = dailyForDate(prev.daily, todayKey);
      const streakUpdate = updateStreakOnActivity(
        prev.profile.streakDays,
        prev.profile.lastActiveDate,
        todayKey
      );
      return {
        ...prev,
        profile: { ...prev.profile, ...streakUpdate },
        daily: {
          ...daily,
          casesCompleted: daily.casesCompleted + 1,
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
      const daily = dailyForDate(prev.daily, todayKey);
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
          ...daily,
          podcastsListened: already
            ? daily.podcastsListened
            : daily.podcastsListened + 1,
        },
      };
    });
  }, []);

  const exportBackupJson = useCallback((): string => {
    const payload = {
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      data: {
        seededVersion: state.seededVersion ?? CURRENT_SEED_VERSION,
        profile: state.profile,
        knowledgeEntries: state.knowledgeEntries,
        cards: state.cards,
        mistakes: state.mistakes,
        cases: state.cases,
        podcasts: state.podcasts,
        daily: state.daily,
        activeSession: state.activeSession ?? null,
        externalKnowledge: state.externalKnowledge ?? createEmptyExternalKnowledgeStore(),
      },
    };
    return JSON.stringify(payload, null, 2);
  }, [state]);

  const importBackupJson = useCallback(
    async (rawText: string): Promise<BackupImportResult> => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return { ok: false, error: '文件不是有效的 JSON 格式，请检查是否选错备份文件。' };
      }

      const validated = StudyBackupSchema.safeParse(parsedJson);
      if (!validated.success) {
        const firstIssue = validated.error.issues[0]?.message;
        return {
          ok: false,
          error: firstIssue
            ? `备份校验未通过：${firstIssue}`
            : '备份文件结构校验未通过，未覆盖当前学习数据。',
        };
      }

      const { data, schemaVersion } = validated.data;
      const defaults = createDefaultState();
      // Run the EXACT SAME unified migration pipeline so v1/v2 backups receive v3/v4/ext:: enrichment cleanly
      const migrated = migrateStudyState(
        {
          seededVersion: data.seededVersion ?? (schemaVersion <= 1 ? 1 : 2),
          profile: data.profile,
          knowledgeEntries: data.knowledgeEntries as KnowledgeEntry[] | undefined,
          cards: data.cards as StudyFlashcard[],
          mistakes: data.mistakes as unknown as MistakeRecord[],
          cases: data.cases as unknown as ClinicalCase[],
          podcasts: data.podcasts as unknown as PodcastEpisode[],
          daily: data.daily,
          activeSession: data.activeSession ?? null,
          externalKnowledge: data.externalKnowledge,
        },
        defaults
      );

      return commitRecovery(migrated);
    },
    [commitRecovery]
  );

  return {
    ...state,
    externalKnowledge: state.externalKnowledge ?? createEmptyExternalKnowledgeStore(),
    startupError,
    bundledKnowledgeStatus,
    storageError,
    storageUsage,
    storageHydrated,
    corruptBackupRaw,
    dismissStorageError,
    confirmResetCorruptStorage,
    setShiftMode,
    setExamDate,
    toggleDarkMode,
    setCurrentCourseProgress,
    recordLastStudiedEntry,
    toggleKnowledgeStar,
    updateKnowledgeEntry,
    verifyKnowledgeEntry,
    addKnowledgeEntry,
    addCardFromKnowledgeEntry,
    startTimedSession,
    clearActiveSession,
    recordCardReview,
    toggleCardStar,
    verifyFlashcard,
    updateFlashcard,
    setCardSuspended,
    importExternalKnowledgeJson,
    submitKnowledgeFeedback,
    exportFeedbackJson,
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
