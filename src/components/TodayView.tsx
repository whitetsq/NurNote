import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  Bookmark,
  Calendar,
  Camera,
  ChevronRight,
  Layers,
  Play,
  Search,
  ShieldAlert,
  Stethoscope,
  X,
} from 'lucide-react';
import type {
  ActiveReviewSession,
  DailyProgress,
  ExternalKnowledgeStore,
  KnowledgeEntry,
  MicroSessionMinutes,
  MistakeRecord,
  NursingSubject,
  StudyFlashcard,
  StudyProfile,
} from '../types/study';
import {
  buildExternalTaxonomy,
  formatReleaseStatusLabel,
  isProductionReleaseBlocked,
} from '../utils/externalKnowledge';
import {
  computeSubjectMastery,
  canAutoReview,
  getDueCards,
  isFlashcardRevoked,
} from '../utils/fsrsEngine';
import {
  MICRO_SESSION_PRESETS,
  searchAllStudyItems,
  type UnifiedSearchHit,
} from '../utils/knowledgeSearch';
import { EXAM_TRACKS, getDaysUntilExam } from '../utils/studyStats';

export type AppTab = 'today' | 'knowledge' | 'memory' | 'practice';

interface TodayViewProps {
  profile: StudyProfile;
  knowledgeEntries: KnowledgeEntry[];
  cards: StudyFlashcard[];
  externalKnowledge?: ExternalKnowledgeStore;
  mistakes: MistakeRecord[];
  casesCount?: number;
  daily: DailyProgress;
  activeSession?: ActiveReviewSession | null;
  onExamDateChange: (date: string) => void;
  onStartTimedSession: (minutes: MicroSessionMinutes, topic?: { section: string; chapter: string }) => void;
  onResumeActiveSession: () => void;
  onStartDueReview: (subject?: NursingSubject, deckMode?: 'due' | 'all') => void;
  onOpenKnowledgeEntry: (entryId: string) => void;
  onOpenChapterLibrary?: (options?: {
    section?: string;
    chapter?: string;
    candidateId?: string;
  }) => void;
  onStartExternalReview?: (options?: {
    section?: string;
    candidateId?: string;
    deckMode?: 'due' | 'all' | 'suspended';
  }) => void;
  onSearchKnowledge: (query: string) => void;
  onOpenStarredKnowledge: () => void;
  onNavigatePractice: (subTab: 'mistakes' | 'cases' | 'audio') => void;
  onNavigateTab: (tab: AppTab) => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  profile,
  knowledgeEntries,
  cards,
  externalKnowledge,
  mistakes,
  casesCount = 0,
  daily,
  activeSession,
  onExamDateChange,
  onStartTimedSession,
  onResumeActiveSession,
  onStartDueReview,
  onOpenKnowledgeEntry,
  onOpenChapterLibrary,
  onStartExternalReview,
  onSearchKnowledge,
  onOpenStarredKnowledge,
  onNavigatePractice,
  onNavigateTab,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingDate, setEditingDate] = useState(false);
  const [lookupId, setLookupId] = useState('');
  const lookup = cards.find(c => c.id === lookupId && !c.suspended && !isFlashcardRevoked(c));
  const [selectedDiscipline, setSelectedDiscipline] = useState<string>('');

  const [tick, refreshTime] = useState(0);
  // Imports and recovery can add cards with due times newer than the last timer tick.
  const now = useMemo(() => new Date(), [cards, tick]);
  React.useEffect(() => {
    const refresh = () => refreshTime(value => value + 1);
    const interval = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const available = useMemo(() => getDueCards(cards, now), [cards, now]);
  const scheduled = available.filter(c => c.fsrs.reps > 0 || c.externalMeta?.needsRelearn).length;
  const held = cards.filter(c => !c.suspended && !isFlashcardRevoked(c) && !canAutoReview(c)).length;
  const shortCount = Math.min(3, available.length);
  const revokedCount = cards.filter((c) => isFlashcardRevoked(c)).length;
  const suspendedCount = cards.filter((c) => c.suspended && !isFlashcardRevoked(c)).length;
  const activeCardCount = cards.length - suspendedCount - revokedCount;

  const externalCards = useMemo(
    () => cards.filter((c) => c.source === 'external-pack'),
    [cards]
  );
  const taxonomy = useMemo(
    () =>
      externalKnowledge && Object.keys(externalKnowledge.facts).length > 0
        ? buildExternalTaxonomy(externalKnowledge.facts, externalCards, now)
        : [],
    [externalKnowledge, externalCards, now]
  );

  const activeDisciplineGroup = useMemo(() => {
    if (taxonomy.length === 0) return null;
    if (selectedDiscipline) {
      const found = taxonomy.find((sec) => sec.section === selectedDiscipline);
      if (found) return found;
    }
    return taxonomy[0];
  }, [taxonomy, selectedDiscipline]);

  const chapterCounts = new Map<string, number>();
  for (const card of available) {
    const path = card.externalMeta?.candidatePath;
    if (path && path[0] === activeDisciplineGroup?.section) {
      chapterCounts.set(path[1], (chapterCounts.get(path[1]) ?? 0) + 1);
    }
  }
  const latestPkg = externalKnowledge?.packages[0] ?? null;
  const totalChapterFacts = externalKnowledge ? Object.keys(externalKnowledge.facts).length : 0;
  const totalChapterCandidates = useMemo(
    () => taxonomy.reduce((sum, s) => sum + s.candidateCount, 0),
    [taxonomy]
  );

  const daysLeft = getDaysUntilExam(profile.examDate, now);
  const currentTrack =
    EXAM_TRACKS.find((t) => t.id === profile.examTrack) ?? EXAM_TRACKS[0];
  const subjectStats = computeSubjectMastery(cards, now);

  const liveSearchHits = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return searchAllStudyItems(knowledgeEntries, cards, mistakes, searchQuery, 6);
  }, [knowledgeEntries, cards, mistakes, searchQuery]);

  const hasStudiedHistory = useMemo(
    () =>
      Boolean(
        profile.lastStudiedEntryId &&
          knowledgeEntries.some((e) => e.id === profile.lastStudiedEntryId)
      ),
    [knowledgeEntries, profile.lastStudiedEntryId]
  );

  const lastEntry = useMemo(() => {
    if (!profile.lastStudiedEntryId) return knowledgeEntries[0] ?? null;
    return (
      knowledgeEntries.find((e) => e.id === profile.lastStudiedEntryId) ??
      knowledgeEntries[0] ??
      null
    );
  }, [knowledgeEntries, profile.lastStudiedEntryId]);

  const starredTotal = useMemo(
    () =>
      knowledgeEntries.filter((e) => e.starred).length +
      cards.filter((c) => c.starred).length,
    [knowledgeEntries, cards]
  );

  const unmasteredMistakes = useMemo(
    () => mistakes.filter((m) => m.verificationStatus !== 'builtin' && !m.mastered).length,
    [mistakes]
  );

  const remainingSessionCards = activeSession
    ? Math.max(0, activeSession.cardIds.length - activeSession.completedIds.length)
    : 0;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      onSearchKnowledge(searchQuery.trim());
    } else {
      onNavigateTab('knowledge');
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Calm Header + Instant Global Knowledge Search */}
      <section className="space-y-3.5">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-[17px] sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
            今日备考
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            今日复习{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {daily.cardsReviewed}
            </strong>{' '}
            次 · 有效卡{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {activeCardCount}
            </strong>
          </p>
        </div>

        {/* Upfront Global Search Bar with Live Dropdown */}
        <div className="relative">
          <form onSubmit={handleSearchSubmit}>
            <label htmlFor="home-global-search" className="sr-only">
              搜索考点、章节、药物、症状或记忆卡
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="home-global-search"
              type="search"
              value={searchQuery}
              onChange={(e) => { setLookupId(''); setSearchQuery(e.target.value); }}
              placeholder="搜考点、章节、药物、症状或口诀…"
              className="w-full min-h-[46px] pl-10 pr-10 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/90 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 shadow-xs focus:outline-none focus:border-[#0E746D] dark:focus:border-[#5EEAD4]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => { setLookupId(''); setSearchQuery(''); }}
                aria-label="清空首页搜索"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </form>

          {/* Live Instant Unified Search Dropdown */}
          {lookup && searchQuery.trim() ? (
            <article aria-label="卡片速查" className="mt-3 rounded-2xl bg-white dark:bg-[#131C21] border border-teal-700/25 p-5 space-y-3">
              <p className="text-xs text-teal-700 dark:text-teal-300">{lookup.subject} · {lookup.chapter}</p>
              <h2 className="font-semibold">{lookup.front}</h2>
              <p className="text-sm leading-7 whitespace-pre-line">{lookup.back}</p>
              {lookup.externalMeta && <p className="text-xs text-amber-700 dark:text-amber-300">
                {canAutoReview(lookup) ? '试学内容待审核' : '优先复核中，已排除出碎片复习'} · 不用于临床决策
              </p>}
              <button type="button" onClick={() => setLookupId('')} className="min-h-11 text-sm font-semibold text-teal-700 dark:text-teal-300">返回搜索结果</button>
            </article>
          ) : searchQuery.trim() && (
            <div
              role="region"
              aria-label="即时知识搜索结果"
              className="mt-2 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800/80"
            >
              {liveSearchHits.length > 0 ? (
                <>
                  {liveSearchHits.map((hit: UnifiedSearchHit) => {
                    const kindLabel =
                      hit.kind === 'entry' ? '词典' : hit.kind === 'card' ? '记忆卡' : '错题';
                    const handleHitClick = () => {
                      if (hit.kind === 'card') setLookupId(hit.id);
                      else if (hit.kind === 'entry') onOpenKnowledgeEntry(hit.id);
                      else onNavigatePractice('mistakes');
                    };
                    return (
                      <button
                        key={`${hit.kind}-${hit.id}`}
                        type="button"
                        onClick={handleHitClick}
                        className="w-full text-left px-4 py-3 hover:bg-[#F4F9F8] dark:hover:bg-[#162629] transition-colors flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {hit.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                            {hit.kind === 'card' ? '点开速查 · 不计入复习' : hit.subtitle}
                          </p>
                        </div>
                        <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                          <span className="font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                            {kindLabel}
                          </span>
                          <span className="mx-1">·</span>
                          <span>{hit.subject}</span>
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => onSearchKnowledge(searchQuery.trim())}
                    className="w-full px-4 py-2.5 text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] bg-[#F7FAFA] dark:bg-[#0E171B] hover:bg-[#EEF5F4] dark:hover:bg-[#132629] text-center"
                  >
                    在完整词典中查看「{searchQuery.trim()}」全部结果 →
                  </button>
                </>
              ) : (
                <div className="px-4 py-4 flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    词典、记忆卡与错题均未匹配「{searchQuery.trim()}」
                  </span>
                  <button
                    type="button"
                    onClick={() => onSearchKnowledge(searchQuery.trim())}
                    className="font-semibold text-[#0E746D] dark:text-[#5EEAD4] whitespace-nowrap"
                  >
                    去词典整理收录 →
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section aria-label="碎片复习" className="rounded-3xl bg-[#E6F3EF] dark:bg-[#132926] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 text-xs text-teal-800 dark:text-teal-200">
          <span className="font-semibold">{remainingSessionCards ? '上次的进度已保留' : '碎片复习'}</span>
          <span>{scheduled} 张到期 · {available.length - scheduled} 张新卡</span>
        </div>
        <button type="button"
          onClick={() => remainingSessionCards ? onResumeActiveSession() :
            shortCount ? onStartTimedSession(1) : onStartDueReview(undefined, 'all')}
          disabled={!activeCardCount && !remainingSessionCards}
          className="mt-4 min-h-16 w-full flex items-center justify-center gap-3 rounded-2xl bg-[#0E746D] text-white font-semibold disabled:opacity-60">
          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
          {remainingSessionCards ? '继续复习 · 剩余 ' + remainingSessionCards + ' 张' :
            shortCount ? '来 ' + shortCount + ' 张 · 约 1 分钟' : activeCardCount ? '自由查看卡片' : '暂无可用卡片'}
        </button>
        {!remainingSessionCards && available.length > 3 && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            {MICRO_SESSION_PRESETS.slice(1).filter((_, index) => !index || available.length > 8).map(preset => (
              <button type="button" key={preset.minutes} onClick={() => onStartTimedSession(preset.minutes)}
                className="min-h-12 rounded-xl bg-white dark:bg-[#162422] text-sm font-semibold text-teal-800 dark:text-teal-200 only:col-span-2">
                {Math.min(available.length, preset.cardLimit)} 张 · {preset.label}
              </button>
            ))}
          </div>
        )}
        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span>{remainingSessionCards ? '已完成 ' + activeSession!.completedIds.length + ' 张' :
            shortCount ? '随时暂停，下次接着学' : '没有待复习的卡片'}</span>
          <button type="button" className="min-h-11 font-semibold text-teal-800 dark:text-teal-200"
            onClick={() => taxonomy.length && onOpenChapterLibrary ? onOpenChapterLibrary() : onNavigateTab('knowledge')}>
            {taxonomy.length ? '按章节学习' : '查词典'} →
          </button>
        </div>
      </section>

      {/* Row 2: Built-In Discipline & Chapter Study Hub (Primary Learning Entry) */}
      {taxonomy.length > 0 && activeDisciplineGroup && (
        <section
          aria-label="学科分类与章节学习"
          className="rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                  <span>学科分类与章节学习</span>
                </h2>
                <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                  {taxonomy.length} 学科 · {totalChapterCandidates} 考点 · {totalChapterFacts} 张章节卡
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onStartExternalReview && (
                <button
                  type="button"
                  onClick={() =>
                    onStartExternalReview({
                      section: activeDisciplineGroup.section,
                      deckMode: chapterCounts.size ? 'due' : 'all',
                    })
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-[#EEF5F4] dark:bg-[#132629] text-[#0E746D] dark:text-[#5EEAD4] text-xs font-semibold hover:bg-[#DFEFEC] dark:hover:bg-[#183236] transition-colors whitespace-nowrap"
                >
                  查看{activeDisciplineGroup.section}
                </button>
              )}
              {onOpenChapterLibrary && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenChapterLibrary({ section: activeDisciplineGroup.section })
                  }
                  className="min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#0E746D] dark:hover:text-[#5EEAD4] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>全部章节</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Discipline Switcher Tabs */}
          <div
            role="tablist"
            aria-label="选择临床学科"
            className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1"
          >
            {taxonomy.map((sec) => {
              const active = sec.section === activeDisciplineGroup.section;
              return (
                <button
                  key={sec.section}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedDiscipline(sec.section)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    active
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                      : 'bg-[#F6F8F9] dark:bg-[#0E171B] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {sec.section} ({sec.cardCount})
                </button>
              );
            })}
          </div>

          {/* Chapters Grid for Selected Discipline */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {activeDisciplineGroup.chapters.map(ch => {
              const count = chapterCounts.get(ch.chapter) ?? 0;
              return (
                <div key={ch.chapter} className="flex items-center gap-2 bg-[#F7FAFA] dark:bg-[#0E171B] rounded-2xl px-3">
                  <button type="button"
                    onClick={() => onOpenChapterLibrary?.({ section: activeDisciplineGroup.section, chapter: ch.chapter })}
                    className="flex-1 min-w-0 py-3 text-left">
                    <p className="text-sm font-medium">{ch.chapter}</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {ch.candidates.length} 考点 · {ch.cardCount} 张卡
                    </p>
                  </button>
                  {!remainingSessionCards && count > 0 ? (
                    <button type="button" aria-label={ch.chapter + '，复习 ' + Math.min(3, count) + ' 张'}
                      onClick={() => onStartTimedSession(1, { section: activeDisciplineGroup.section, chapter: ch.chapter })}
                      className="min-h-11 px-2 rounded-xl font-semibold text-sm text-teal-800 dark:text-teal-200">
                      练 {Math.min(3, count)} 张
                    </button>
                  ) : <ChevronRight className="size-4 text-slate-400" aria-hidden="true" />}
                </div>
              );
            })}
          </div>

          {held > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{held} 张待优先复核，已从自动复习中排除。</p>}
          {/* Quiet Unboxed Trial & Governance Disclosure (Requirement 8) */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                试学内置知识库 · 待独立专业审核
                {latestPkg && isProductionReleaseBlocked(latestPkg.production_release_status)
                  ? ` · ${formatReleaseStatusLabel(latestPkg.production_release_status)}`
                  : ''}{' '}
                · 不用于临床决策
              </span>
            </span>
            <span className="text-slate-400 dark:text-slate-500">
              发现内容存疑可在卡片页点击「反馈纠错」并暂停该卡
            </span>
          </div>
        </section>
      )}

      {/* Row 3: Practice Tasks + 4-Subject Exam Mastery */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Left: Practice Tasks & High-Frequency Dictionary */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              专项练习与速查
            </h2>
            <span className="text-xs text-slate-400 dark:text-slate-500">
              错题 · 病例 · 词典
            </span>
          </div>

          {/* 4 Structured Practice & Study Task Tiles */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigatePractice('mistakes')}
              className="min-h-[68px] rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] px-3 py-3 flex items-center gap-2.5 text-left transition-colors"
            >
              <Camera className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  拍题错题拆解
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                  {unmasteredMistakes ? unmasteredMistakes + ' 道待巩固' : '查看示例或添加错题'}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigatePractice('cases')}
              className="min-h-[68px] rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] px-3 py-3 flex items-center gap-2.5 text-left transition-colors"
            >
              <Stethoscope className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  病例分析推演
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                  {casesCount} 个 A3/A4 病例
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('knowledge')}
              className="min-h-[68px] rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] px-3 py-3 flex items-center gap-2.5 text-left transition-colors"
            >
              <BookMarked className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  高频知识词典
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                  {knowledgeEntries.length} 条速查词条
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenStarredKnowledge}
              className="min-h-[68px] rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] px-3 py-3 flex items-center gap-2.5 text-left transition-colors"
            >
              <Bookmark className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  我的收藏
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                  {starredTotal} 条已收藏
                </p>
              </div>
            </button>
          </div>

          {/* Compact Continue Last Study / Recommended Entry */}
          {lastEntry && (
            <button
              type="button"
              onClick={() => onOpenKnowledgeEntry(lastEntry.id)}
              className="w-full text-left rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] hover:bg-[#EEF5F4] dark:hover:bg-[#132629] px-4 py-3 transition-colors flex items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs text-[#0E746D] dark:text-[#5EEAD4]">
                  {hasStudiedHistory ? '继续查看' : '高频推荐'} · {lastEntry.subject}
                </p>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {lastEntry.title}
                </p>
              </div>
              <span className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#131C21] text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>查看</span>
              </span>
            </button>
          )}
        </div>

        {/* Right: Exam Countdown + 4-Subject Exam Outline Progress */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                <span>
                  {currentTrack.name}（{currentTrack.code}）
                </span>
              </p>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono-num text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50">
                  {profile.examDate ? daysLeft : '未设考期'}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {profile.examDate && '天 · 目标 ' + profile.examDate}
                </span>
              </div>
            </div>

            {editingDate ? (
              <div className="flex flex-col items-end gap-1">
                <label htmlFor="home-exam-date-input" className="sr-only">
                  修改目标考试日期
                </label>
                <input
                  id="home-exam-date-input"
                  type="date"
                  value={profile.examDate}
                  onChange={(e) => {
                    onExamDateChange(e.target.value);
                  }}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1418] px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setEditingDate(false)}
                  className="text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4]"
                >
                  完成
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditingDate(true)}
                className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] hover:bg-[#EEF5F4] dark:hover:bg-[#16292D] transition-colors whitespace-nowrap"
              >
                {profile.examDate ? '改考期' : '设考期'}
              </button>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                四科考纲分布
              </span>
              <span className="text-slate-400 tabular-nums">
                共 {activeCardCount} 张有效卡
              </span>
            </div>
            {subjectStats.map((stat) => (
              <button
                key={stat.subject}
                type="button"
                onClick={() => onStartDueReview(stat.subject)}
                className="w-full text-left group space-y-1.5"
              >
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200 group-hover:text-[#0E746D] dark:group-hover:text-[#5EEAD4] transition-colors">
                    {stat.subject}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                    待复习 {stat.dueCards} / 共 {stat.totalCards} · {stat.masteryPercent}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0E746D] dark:bg-[#2DD4BF] transition-all duration-300"
                    style={{ width: `${stat.masteryPercent}%` }}
                  />
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
