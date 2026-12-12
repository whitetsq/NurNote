import { getTodayDateKey } from './utils/studyStats';
import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  CalendarCheck2,
  ClipboardCheck,
  Headphones,
  Moon,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { FlashcardView } from './components/FlashcardView';
import { KnowledgeDictionaryView } from './components/KnowledgeDictionaryView';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  PermissionGuideModal,
} from './components/PermissionGuideModal';
import { PodcastView } from './components/PodcastView';
import { PracticeHubView, type PracticeSubTab } from './components/PracticeHubView';
import { SettingsModal, type AuthStatusPayload } from './components/SettingsModal';
import { TodayView, type AppTab } from './components/TodayView';
import { UpdateModal } from './components/UpdateModal';
import { useStudyStore } from './hooks/useStudyStore';
import type { MicroSessionMinutes, NursingSubject } from './types/study';
import { apiFetch } from './utils/apiClient';
import {
  checkRelease,
  isTrial,
  getSkippedApkVersion,
  setSkippedApkVersion,
  shouldPromptApkUpdate,
  type ReleaseCheckInfo,
} from './utils/appUpdate';
import { advanceMicroSession } from './utils/studyMigration';
import { getDueCards } from './utils/fsrsEngine';
import {
  getCurrentAppVersion,
  initNativeSafeArea,
  saveJsonDocument,
  isNativeAndroidApp,
  syncSystemBarsTheme,
} from './utils/nativeBridge';

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'today', label: '今日记忆', mobileLabel: '今日', icon: CalendarCheck2 },
  { id: 'knowledge', label: '知识词典', mobileLabel: '知识', icon: BookMarked },
  { id: 'memory', label: '记忆卡片', mobileLabel: '记忆', icon: BookOpen },
  { id: 'practice', label: '错题与练习', mobileLabel: '练习', icon: ClipboardCheck },
];

// Guard against duplicate startup release checks across re-mounts or tab switches
let hasCheckedReleaseThisLaunch = false;

export default function App() {
  const store = useStudyStore();
  const [activeTab, setActiveTab] = useState<AppTab>('today');
  const [cardSubjectHint, setCardSubjectHint] = useState<NursingSubject | '全部'>('全部');
  const [cardDeckModeHint, setCardDeckModeHint] = useState<'due' | 'all' | 'suspended'>('due');
  const [cardSourceFilterHint, setCardSourceFilterHint] = useState<'all' | 'external' | 'builtin'>('all');
  const [cardExternalSectionHint, setCardExternalSectionHint] = useState<string>('全部学科');
  const [cardCandidateIdHint, setCardCandidateIdHint] = useState<string>('');
  const [finished, setFinished] = useState<{ count: number; retried: number } | null>(null);
  const [memoryNavNonce, setMemoryNavNonce] = useState(0);
  const [knowledgeModeHint, setKnowledgeModeHint] = useState<'dictionary' | 'external' | null>(null);
  const [knowledgeSectionHint, setKnowledgeSectionHint] = useState<string | null>(null);
  const [knowledgeChapterHint, setKnowledgeChapterHint] = useState<string | null>(null);
  const [knowledgeCandidateHint, setKnowledgeCandidateHint] = useState<string | null>(null);
  const [knowledgeQueryHint, setKnowledgeQueryHint] = useState('');
  const [knowledgeEntryHint, setKnowledgeEntryHint] = useState<string | null>(null);
  const [knowledgeStarredHint, setKnowledgeStarredHint] = useState(false);
  const [knowledgeNavNonce, setKnowledgeNavNonce] = useState(0);
  const [practiceSubTab, setPracticeSubTab] = useState<PracticeSubTab>('mistakes');
  const [showAudioDrawer, setShowAudioDrawer] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsOpenAdvanced, setSettingsOpenAdvanced] = useState(false);
  const [showPermissionGuide, setShowPermissionGuide] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<ReleaseCheckInfo | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<ReleaseCheckInfo | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusPayload | null>(null);
  const [pendingSessionInterrupt, setPendingSessionInterrupt] = useState<{
    targetLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const currentVersion = getCurrentAppVersion();

  // Initialize native Android WindowInsets safe-area CSS variables (no-op on Web/PWA)
  useEffect(() => {
    return initNativeSafeArea();
  }, []);

  // Sync status bar & navigation bar icon contrast + browser theme-color with dark mode
  useEffect(() => {
    syncSystemBarsTheme(store.profile.darkMode);
  }, [store.profile.darkMode]);

  // Check backend auth status asynchronously without blocking startup
  useEffect(() => {
    let active = true;
    apiFetch('/api/auth/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AuthStatusPayload | null) => {
        if (active && data) setAuthStatus(data);
      })
      .catch(() => {
        // Offline mode — never block startup
      });
    return () => {
      active = false;
    };
  }, []);

  // Only check after local study data is usable. Never interrupt a review.
  useEffect(() => {
    if (!store.storageHydrated || !isNativeAndroidApp() || hasCheckedReleaseThisLaunch) return;
    const controller = new AbortController();
    const check = () => {
      if (!navigator.onLine || hasCheckedReleaseThisLaunch) return;
      hasCheckedReleaseThisLaunch = true;
      void checkRelease(controller.signal).then(data => {
        if (!controller.signal.aborted && shouldPromptApkUpdate({
          isNativeApk: true, currentVersion, latestVersion: data.latestVersion,
          skippedVersion: getSkippedApkVersion(),
        })) setUpdateNotice(data);
      }).catch(() => { /* Offline learning remains available. */ });
    };
    window.addEventListener('online', check);
    check();
    return () => {
      window.removeEventListener('online', check);
      controller.abort();
    };
  }, [currentVersion, store.storageHydrated]);

  const dueCount = getDueCards(store.cards).filter(c => c.fsrs.reps || c.externalMeta?.needsRelearn).length;
  const hasChapterKnowledge = Object.keys(store.externalKnowledge.facts).length > 0;
  const resolvedKnowledgeMode: 'dictionary' | 'external' =
    knowledgeModeHint ?? (hasChapterKnowledge ? 'external' : 'dictionary');
  const needsInviteUnlock = Boolean(authStatus?.authEnabled && !authStatus.authenticated);

  const openSettingsModal = (expandAdvanced = false) => {
    setSettingsOpenAdvanced(expandAdvanced);
    setShowSettings(true);
  };

  const handleNavigateTab = (tab: AppTab) => {
    setFinished(null);
    if (tab === 'knowledge') {
      setKnowledgeStarredHint(false);
      if (knowledgeModeHint === null && hasChapterKnowledge) {
        setKnowledgeModeHint('external');
      }
    }
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenKnowledgeEntry = (entryId: string) => {
    store.recordLastStudiedEntry(entryId);
    setKnowledgeModeHint('dictionary');
    setKnowledgeSectionHint(null);
    setKnowledgeChapterHint(null);
    setKnowledgeCandidateHint(null);
    setKnowledgeEntryHint(entryId);
    setKnowledgeQueryHint('');
    setKnowledgeStarredHint(false);
    setKnowledgeNavNonce((n) => n + 1);
    setActiveTab('knowledge');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenChapterLibrary = (options?: {
    section?: string;
    chapter?: string;
    candidateId?: string;
  }) => {
    setKnowledgeModeHint('external');
    setKnowledgeSectionHint(options?.section ?? null);
    setKnowledgeChapterHint(options?.chapter ?? null);
    setKnowledgeCandidateHint(options?.candidateId ?? null);
    setKnowledgeEntryHint(null);
    setKnowledgeQueryHint('');
    setKnowledgeStarredHint(false);
    setKnowledgeNavNonce((n) => n + 1);
    setActiveTab('knowledge');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSearchKnowledge = (query: string) => {
    setKnowledgeModeHint('dictionary');
    setKnowledgeSectionHint(null);
    setKnowledgeChapterHint(null);
    setKnowledgeCandidateHint(null);
    setKnowledgeEntryHint(null);
    setKnowledgeQueryHint(query);
    setKnowledgeStarredHint(false);
    setKnowledgeNavNonce((n) => n + 1);
    setActiveTab('knowledge');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenStarredKnowledge = () => {
    setKnowledgeModeHint('dictionary');
    setKnowledgeSectionHint(null);
    setKnowledgeChapterHint(null);
    setKnowledgeCandidateHint(null);
    setKnowledgeEntryHint(null);
    setKnowledgeQueryHint('');
    setKnowledgeStarredHint(true);
    setKnowledgeNavNonce((n) => n + 1);
    setActiveTab('knowledge');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartTimedSession = (minutes: MicroSessionMinutes, topic?: { section: string; chapter: string }) => {
    if (!store.startTimedSession(minutes, topic)) return;
    setFinished(null);
    setCardSubjectHint('全部');
    setCardDeckModeHint('due');
    setCardSourceFilterHint('all');
    setCardExternalSectionHint('全部学科');
    setCardCandidateIdHint('');
    setMemoryNavNonce((n) => n + 1);
    setActiveTab('memory');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeSessionRemaining = store.activeSession
    ? Math.max(0, store.activeSession.cardIds.length - store.activeSession.completedIds.length)
    : 0;

  const executeStartDueReview = (
    subject?: NursingSubject,
    deckMode: 'due' | 'all' = 'due'
  ) => {
    setFinished(null);
    store.clearActiveSession();
    setCardSubjectHint(subject ?? '全部');
    setCardDeckModeHint(deckMode);
    setCardSourceFilterHint('all');
    setCardExternalSectionHint('全部学科');
    setCardCandidateIdHint('');
    setMemoryNavNonce((n) => n + 1);
    setActiveTab('memory');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartDueReview = (
    subject?: NursingSubject,
    deckMode: 'due' | 'all' = 'due'
  ) => {
    if (activeSessionRemaining > 0) {
      const targetLabel = subject ? `${subject}复习` : deckMode === 'all' ? '全部卡片' : '到期复习';
      setPendingSessionInterrupt({
        targetLabel,
        onConfirm: () => executeStartDueReview(subject, deckMode),
      });
      return;
    }
    executeStartDueReview(subject, deckMode);
  };

  const executeStartExternalReview = (options?: {
    section?: string;
    candidateId?: string;
    deckMode?: 'due' | 'all' | 'suspended';
  }) => {
    setFinished(null);
    store.clearActiveSession();
    setCardSubjectHint('全部');
    setCardDeckModeHint(options?.deckMode ?? 'due');
    setCardSourceFilterHint('external');
    setCardExternalSectionHint(options?.section ?? '全部学科');
    setCardCandidateIdHint(options?.candidateId ?? '');
    setMemoryNavNonce((n) => n + 1);
    setActiveTab('memory');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartExternalReview = (options?: {
    section?: string;
    candidateId?: string;
    deckMode?: 'due' | 'all' | 'suspended';
  }) => {
    if (activeSessionRemaining > 0) {
      setPendingSessionInterrupt({
        targetLabel: '章节知识卡片',
        onConfirm: () => executeStartExternalReview(options),
      });
      return;
    }
    executeStartExternalReview(options);
  };

  const returnIfLastPaused = (id: string) => {
    const session = store.activeSession;
    if (session && activeSessionRemaining === 1 && session.cardIds.includes(id) &&
        !session.completedIds.includes(id)) handleNavigateTab('today');
  };

  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [resetPending, setResetPending] = useState(false);
  const handleDownloadCorruptBackup = async () => {
    if (!store.corruptBackupRaw) return;
    try {
      setRecoveryMessage(await saveJsonDocument(store.corruptBackupRaw,
        `nurnote-corrupt-raw-${getTodayDateKey()}.json`));
    } catch {
      setRecoveryMessage('保存失败，请重试。原始数据仍保留在本机。');
    }
  };

  const handleNavigatePractice = (subTab: PracticeSubTab) => {
    setPracticeSubTab(subTab);
    setActiveTab('practice');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!store.storageHydrated) {
    return (
      <main className="min-h-dvh grid place-items-center bg-stone-50 p-6 text-center text-stone-800">
        {store.startupError ? (
          <section role="alert" className="max-w-md space-y-4">
            <h1 className="text-xl font-semibold">学习记录或知识库加载失败</h1>
            <p>{store.startupError}</p>
            <p>请检查可用空间和存储权限，保留应用数据。若仍失败，请联系维护者核对安装包。</p>
            <button className="rounded-xl bg-teal-700 px-5 py-3 text-white" onClick={() => window.location.reload()}>重新加载</button>
          </section>
        ) : <p role="status">正在加载学习记录和知识库…</p>}
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8F9] dark:bg-[#0D1418] text-slate-900 dark:text-slate-100">
      <OfflineIndicator />

      {/* Mobile Sticky Top Bar with Safe-Area Top Fill */}
      <header className="lg:hidden sticky top-0 z-30 pt-safe px-safe bg-white/95 dark:bg-[#111A1F]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="h-[52px] px-4 flex items-center justify-between gap-2">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              handleNavigateTab('today');
            }}
            className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
          >
            护小记
          </a>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowAudioDrawer(true)}
              aria-label="打开耳边听学"
              className="min-h-[40px] px-2.5 flex items-center justify-center gap-1 rounded-xl text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] hover:bg-[#EEF5F4] dark:hover:bg-[#16292D] transition-colors whitespace-nowrap"
            >
              <Headphones className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>听学</span>
            </button>
            <button
              type="button"
              onClick={() => openSettingsModal(false)}
              aria-label="打开设置与数据备份"
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              {needsInviteUnlock && (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-2 w-2 h-2 rounded-full bg-amber-500"
                />
              )}
            </button>
            <button
              type="button"
              onClick={store.toggleDarkMode}
              aria-label={store.profile.darkMode ? '切换到日间明亮模式' : '切换到夜班护眼暗色模式'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {store.profile.darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <div className="flex min-h-screen w-full overflow-x-clip">
        {/* Desktop Left Navigation Rail */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 pt-safe pb-safe bg-white dark:bg-[#111A1F] border-r border-slate-200/80 dark:border-slate-800 px-5 py-6 justify-between">
          <div>
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                handleNavigateTab('today');
              }}
              className="block text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 px-2 whitespace-nowrap"
            >
              护小记
            </a>

            <nav aria-label="主导航" className="mt-8 space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigateTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#EEF5F4] dark:bg-[#132928] text-[#0E746D] dark:text-[#5EEAD4]'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'memory' && dueCount > 0 && (
                      <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                        {dueCount}
                      </span>
                    )}
                    {item.id === 'knowledge' && (
                      <span className="font-mono-num text-xs text-slate-400 dark:text-slate-500">
                        {store.knowledgeEntries.length +
                          Object.keys(store.externalKnowledge.facts).length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Lightweight Ear-Study Drawer Trigger */}
            <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowAudioDrawer(true)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F6F9F9] dark:bg-[#132226] hover:bg-[#EEF5F4] dark:hover:bg-[#172B30] text-sm font-medium text-[#0E746D] dark:text-[#5EEAD4] flex items-center justify-between transition-colors whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <Headphones className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                  <span>耳边听学</span>
                </span>
                <span className="font-mono-num text-xs opacity-80">{store.podcasts.length} 期</span>
              </button>
            </div>
          </div>

          <div className="space-y-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => openSettingsModal(false)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 transition-colors whitespace-nowrap"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                <span>设置与数据备份</span>
              </span>
              {needsInviteUnlock && (
                <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  待解锁
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={store.toggleDarkMode}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {store.profile.darkMode ? (
                <>
                  <Sun className="w-4 h-4" aria-hidden="true" />
                  <span>日间明亮模式</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4" aria-hidden="true" />
                  <span>夜班护眼模式</span>
                </>
              )}
            </button>
          </div>
        </aside>

        {/* Main Scrollable Content Area */}
        <main className="flex-1 min-w-0 w-full px-safe lg:ml-64 pb-mobile-nav-safe lg:pb-12">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 lg:py-8">
            {/* Corrupt localStorage protection banner — pauses auto-overwrite until user exports or confirms reset */}
            {store.corruptBackupRaw !== null && (
              <div
                role="alert"
                className="mb-5 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    检测到原有本地学习数据格式异常，已暂存原始数据并暂停自动覆盖写入。建议先导出原始文件，或导入之前的正常备份。{recoveryMessage}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadCorruptBackup}
                    className="min-h-[36px] px-3 rounded-lg bg-amber-700 text-white text-xs font-semibold hover:bg-amber-800 whitespace-nowrap"
                  >
                    导出原始损坏数据
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!resetPending) return setResetPending(true);
                      setResetPending(false);
                      void store.confirmResetCorruptStorage();
                    }}
                    className="min-h-[36px] px-3 rounded-lg border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-900/40 whitespace-nowrap"
                  >
                    {resetPending ? '确认放弃损坏数据并重置' : '重置并恢复写入'}
                  </button>
                  {resetPending && (
                    <button type="button" className="min-h-[40px] px-3 text-xs" onClick={() => setResetPending(false)}>取消重置</button>
                  )}
                </div>
              </div>
            )}

            {/* Loud localStorage failure warning banner */}
            {store.storageError && (
              <div
                role="alert"
                className="mb-5 rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{store.storageError}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    className="min-h-[36px] px-3 rounded-lg bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 whitespace-nowrap"
                  >
                    立即导出备份
                  </button>
                  <button
                    type="button"
                    onClick={store.dismissStorageError}
                    aria-label="关闭存储提醒"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-700 dark:text-rose-300"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {updateNotice && activeTab === 'today' && (
              <div role="status" className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-teal-50 px-3 text-sm text-teal-900">
                <button className="min-h-11 flex-1 text-left" onClick={() => {
                  setAvailableUpdate(updateNotice);
                  setUpdateNotice(null);
                }}>
                  {isTrial ? '试学版' : '护小记'} {updateNotice.tagName} 可更新 · 查看详情
                </button>
                <button aria-label="稍后查看更新" className="min-h-11 min-w-11" onClick={() => setUpdateNotice(null)}>稍后</button>
              </div>
            )}
            {activeTab === 'today' && (
              <TodayView
                profile={store.profile}
                knowledgeEntries={store.knowledgeEntries}
                cards={store.cards}
                externalKnowledge={store.externalKnowledge}
                mistakes={store.mistakes}
                casesCount={store.cases.length}
                daily={store.daily}
                activeSession={store.activeSession}
                onExamDateChange={store.setExamDate}
                onStartTimedSession={handleStartTimedSession}
                onResumeActiveSession={() => handleNavigateTab('memory')}
                onStartDueReview={handleStartDueReview}
                onOpenKnowledgeEntry={handleOpenKnowledgeEntry}
                onOpenChapterLibrary={handleOpenChapterLibrary}
                onStartExternalReview={handleStartExternalReview}
                onSearchKnowledge={handleSearchKnowledge}
                onOpenStarredKnowledge={handleOpenStarredKnowledge}
                onNavigatePractice={handleNavigatePractice}
                onNavigateTab={handleNavigateTab}
              />
            )}

            {activeTab === 'knowledge' && (
              <KnowledgeDictionaryView
                key={`${knowledgeNavNonce}-${resolvedKnowledgeMode}-${knowledgeSectionHint ?? 'all'}-${knowledgeChapterHint ?? 'all'}-${knowledgeStarredHint ? 'star' : 'all'}`}
                entries={store.knowledgeEntries}
                cards={store.cards}
                externalKnowledge={store.externalKnowledge}
                storageUsage={store.storageUsage}
                initialMode={resolvedKnowledgeMode}
                initialSection={knowledgeSectionHint}
                initialChapter={knowledgeChapterHint}
                initialCandidateId={knowledgeCandidateHint}
                initialQuery={knowledgeQueryHint}
                initialEntryId={knowledgeEntryHint}
                initialStarredOnly={knowledgeStarredHint}
                currentCourseSubject={store.profile.currentCourseSubject}
                currentCourseChapter={store.profile.currentCourseChapter}
                onUpdateCourseProgress={store.setCurrentCourseProgress}
                onSelectEntry={store.recordLastStudiedEntry}
                onToggleStar={store.toggleKnowledgeStar}
                onUpdateEntry={store.updateKnowledgeEntry}
                onVerifyEntry={store.verifyKnowledgeEntry}
                onAddEntry={store.addKnowledgeEntry}
                onAddCardFromEntry={store.addCardFromKnowledgeEntry}
                onSetCardSuspended={store.setCardSuspended}
                onSubmitFeedback={store.submitKnowledgeFeedback}
                onExportFeedbackJson={store.exportFeedbackJson}
                onStartExternalReview={handleStartExternalReview}
                onJumpToMemory={(subject) => handleStartDueReview(subject)}
                onOpenSettings={() => openSettingsModal(false)}
                onOpenAdvancedSettings={() => openSettingsModal(true)}
              />
            )}

            {activeTab === 'memory' && finished && (
              <section className="mx-auto max-w-md rounded-3xl bg-white dark:bg-[#131C21] p-7 text-center">
                <p className="text-sm text-teal-700 dark:text-teal-300">本组复习完成</p>
                <h1 className="mt-3 text-3xl font-semibold">复习了 {finished.count} 张</h1>
                <p className="mt-3 text-sm">{finished.retried ? '其中 ' + finished.retried + ' 张补练过' : '本组没有需要补练的卡片'}</p>
                <button className="mt-6 w-full min-h-12 rounded-xl bg-teal-700 text-white" onClick={() => handleNavigateTab('today')}>完成，回首页</button>
                {getDueCards(store.cards).length > 0 && <button className="mt-2 w-full min-h-12 text-teal-700 dark:text-teal-300"
                  onClick={() => handleStartTimedSession(1)}>再来一组 · 综合复习</button>}
              </section>
            )}
            {activeTab === 'memory' && !finished && (
              <FlashcardView
                key={`${memoryNavNonce}-${cardSubjectHint}-${cardDeckModeHint}-${cardSourceFilterHint}-${cardExternalSectionHint}-${cardCandidateIdHint}-${store.activeSession?.startedAt ?? 'free'}`}
                cards={store.cards}
                externalKnowledge={store.externalKnowledge}
                initialSubject={cardSubjectHint}
                initialDeckMode={cardDeckModeHint}
                initialSourceFilter={cardSourceFilterHint}
                initialExternalSection={cardExternalSectionHint}
                initialCandidateId={cardCandidateIdHint}
                activeSession={store.activeSession}
                onPauseSession={() => handleNavigateTab('today')}
                onEndSession={() => { store.clearActiveSession(); handleNavigateTab('today'); }}
                onOpenKnowledgeEntry={handleOpenKnowledgeEntry}
                onOpenExternalCandidate={(candId) =>
                  handleOpenChapterLibrary({ candidateId: candId })
                }
                onReview={(id, rating) => {
                  const session = store.activeSession;
                  store.recordCardReview(id, rating);
                  if (session && !advanceMicroSession(session, id, rating)) {
                    setFinished({ count: session.cardIds.length, retried: session.requeuedIds?.length ?? 0 });
                    window.scrollTo(0, 0);
                  }
                }}
                onToggleStar={store.toggleCardStar}
                onVerifyCard={store.verifyFlashcard}
                onSetCardSuspended={(id, suspended, reason) => {
                  store.setCardSuspended(id, suspended, reason);
                  if (suspended) returnIfLastPaused(id);
                }}
                onSubmitFeedback={input => {
                  const result = store.submitKnowledgeFeedback(input);
                  if (result.ok && input.pauseCard) returnIfLastPaused(input.cardId);
                  return result;
                }}
                onExportFeedbackJson={store.exportFeedbackJson}
                onUpdateCard={store.updateFlashcard}
                onAddCards={store.addFlashcards}
                onOpenSettings={() => openSettingsModal(false)}
              />
            )}

            {activeTab === 'practice' && (
              <PracticeHubView
                initialSubTab={practiceSubTab}
                mistakes={store.mistakes}
                cases={store.cases}
                podcasts={store.podcasts}
                onAddMistake={store.addMistake}
                onConvertMistakeToCard={store.convertMistakeToCard}
                onToggleMistakeMastered={store.toggleMistakeMastered}
                onDeleteMistake={store.deleteMistake}
                onAddCase={store.addCase}
                onCaseCompleted={store.recordCaseCompleted}
                onSaveCaseFlashcard={(card) => store.addFlashcards([card])}
                onAddPodcast={store.addPodcast}
                onMarkPodcastListened={store.recordPodcastListened}
                onOpenSettings={() => openSettingsModal(false)}
              />
            )}
          </div>
        </main>
      </div>

      {/* Settings & Backup Modal */}
      {showSettings && (
        <SettingsModal
          currentVersion={currentVersion}
          externalKnowledge={store.externalKnowledge}
          bundledKnowledgeStatus={store.bundledKnowledgeStatus}
          initialExpandAdvanced={settingsOpenAdvanced}
          storageUsage={store.storageUsage}
          onClose={() => {
            setShowSettings(false);
            setSettingsOpenAdvanced(false);
          }}
          onExportBackup={store.exportBackupJson}
          onImportBackup={store.importBackupJson}
          onImportExternalKnowledge={store.importExternalKnowledgeJson}
          onExportFeedbackJson={() => store.exportFeedbackJson()}
          onAuthChanged={setAuthStatus}
          onOpenPermissionGuide={() => {
            setShowSettings(false);
            setShowPermissionGuide(true);
          }}
          onFoundUpdate={(release) => {
            setShowSettings(false);
            setUpdateNotice(null);
            setAvailableUpdate(release);
          }}
        />
      )}

      {/* On-Demand Permission Explanation Modal */}
      {showPermissionGuide && (
        <PermissionGuideModal
          isFirstRun={false}
          onClose={() => {
            setShowPermissionGuide(false);
          }}
        />
      )}

      {/* Non-intrusive Official APK Release Update Modal */}
      {availableUpdate && !showPermissionGuide && (
        <UpdateModal
          currentVersion={currentVersion}
          release={availableUpdate}
          onSkip={(ver) => {
            setSkippedApkVersion(ver);
            setAvailableUpdate(null);
          }}
          onClose={() => setAvailableUpdate(null)}
        />
      )}

      {/* Lightweight Ear-Study Modal / Bottom-Sheet Drawer */}
      {showAudioDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="耳边听学"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 modal-safe-backdrop"
        >
          <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xl pb-safe sm:pb-0">
            <PodcastView
              episodes={store.podcasts}
              onAddPodcast={store.addPodcast}
              onMarkListened={store.recordPodcastListened}
              onClose={() => setShowAudioDrawer(false)}
              onOpenSettings={() => setShowSettings(true)}
            />
          </div>
        </div>
      )}

      {/* Active Timed Micro-Session Interruption Confirmation Modal */}
      {pendingSessionInterrupt && store.activeSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="session-interrupt-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 modal-safe-backdrop"
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 sheet-safe-bottom sm:pb-6 space-y-4 shadow-xl">
            <h2
              id="session-interrupt-title"
              className="text-base font-bold text-slate-900 dark:text-slate-50"
            >
              还有 {activeSessionRemaining} 张定时复习未完成
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              你正在进行 {store.activeSession.durationMin} 分钟碎片定时复习。切换到「
              {pendingSessionInterrupt.targetLabel}」会结束本次定时队列（已完成卡片的 FSRS
              进度仍会保留）。
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPendingSessionInterrupt(null);
                  handleNavigateTab('memory');
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-xs sm:text-sm font-semibold hover:bg-[#0B5E58] transition-colors"
              >
                保留进度，继续复习
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = pendingSessionInterrupt.onConfirm;
                  setPendingSessionInterrupt(null);
                  action();
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                结束定时并前往
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom 4-Tab Bar: 今日 | 知识 | 记忆 | 练习 */}
      <nav
        aria-label="底部功能切换"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#111A1F]/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 pb-safe px-safe"
      >
        <div className="grid grid-cols-4 h-[60px]">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigateTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'text-[#0E746D] dark:text-[#5EEAD4]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="text-[11px] font-medium tracking-tight leading-none mt-0.5">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
