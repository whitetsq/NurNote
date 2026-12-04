import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  Calendar,
  Camera,
  Clock,
  GraduationCap,
  Play,
  Search,
  X,
} from 'lucide-react';
import type {
  ActiveReviewSession,
  DailyProgress,
  KnowledgeEntry,
  MicroSessionMinutes,
  MistakeRecord,
  NursingSubject,
  StudyFlashcard,
  StudyProfile,
} from '../types/study';
import { computeSubjectMastery, getDueCards } from '../utils/fsrsEngine';
import {
  MICRO_SESSION_PRESETS,
  searchKnowledgeEntries,
} from '../utils/knowledgeSearch';
import { EXAM_TRACKS, getDaysUntilExam } from '../utils/studyStats';

export type AppTab = 'today' | 'knowledge' | 'memory' | 'practice';

interface TodayViewProps {
  profile: StudyProfile;
  knowledgeEntries: KnowledgeEntry[];
  cards: StudyFlashcard[];
  mistakes: MistakeRecord[];
  daily: DailyProgress;
  activeSession?: ActiveReviewSession | null;
  onExamDateChange: (date: string) => void;
  onStartTimedSession: (minutes: MicroSessionMinutes) => void;
  onResumeActiveSession: () => void;
  onStartDueReview: (subject?: NursingSubject) => void;
  onOpenKnowledgeEntry: (entryId: string) => void;
  onSearchKnowledge: (query: string) => void;
  onOpenStarredKnowledge: () => void;
  onNavigatePractice: (subTab: 'mistakes' | 'cases' | 'audio') => void;
  onNavigateTab: (tab: AppTab) => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  profile,
  knowledgeEntries,
  cards,
  mistakes,
  daily,
  activeSession,
  onExamDateChange,
  onStartTimedSession,
  onResumeActiveSession,
  onStartDueReview,
  onOpenKnowledgeEntry,
  onSearchKnowledge,
  onOpenStarredKnowledge,
  onNavigatePractice,
  onNavigateTab,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingDate, setEditingDate] = useState(false);

  const now = new Date();
  const dueTotal = getDueCards(cards, now).length;
  const daysLeft = getDaysUntilExam(profile.examDate, now);
  const currentTrack =
    EXAM_TRACKS.find((t) => t.id === profile.examTrack) ?? EXAM_TRACKS[0];
  const subjectStats = computeSubjectMastery(cards, now);

  const liveSearchHits = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return searchKnowledgeEntries(knowledgeEntries, searchQuery).slice(0, 5);
  }, [knowledgeEntries, searchQuery]);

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
    <div className="space-y-6">
      {/* Calm Header + Instant Global Dictionary Search */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              护小记 · 初级护师随身记忆助手
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
              今天也轻松记住一点
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            今日已记 <strong className="font-mono-num text-slate-800 dark:text-slate-200">{daily.cardsReviewed}</strong> 张 · 词典收录 <strong className="font-mono-num text-slate-800 dark:text-slate-200">{knowledgeEntries.length}</strong> 条
          </p>
        </div>

        {/* Upfront Global Search Bar with Live Dropdown */}
        <div className="relative">
          <form onSubmit={handleSearchSubmit}>
            <label htmlFor="home-global-search" className="sr-only">
              搜索知识点、药物、症状、口诀
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="home-global-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索知识点、药物、症状或口诀…"
              className="w-full min-h-[50px] pl-11 pr-11 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/90 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 shadow-xs focus:outline-none focus:border-[#0E746D] dark:focus:border-[#5EEAD4]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="清空首页搜索"
                className="min-h-[42px] min-w-[42px] flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </form>

          {/* Live Instant Search Dropdown */}
          {searchQuery.trim() && (
            <div
              role="region"
              aria-label="即时知识搜索结果"
              className="mt-2 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800/80"
            >
              {liveSearchHits.length > 0 ? (
                <>
                  {liveSearchHits.map(({ entry }) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        onOpenKnowledgeEntry(entry.id);
                      }}
                      className="w-full text-left px-4 py-3 hover:bg-[#F4F9F8] dark:hover:bg-[#162629] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {entry.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                          {entry.summary}
                        </p>
                      </div>
                      <span className="text-[11px] text-[#0E746D] dark:text-[#5EEAD4] whitespace-nowrap shrink-0">
                        {entry.subject}
                      </span>
                    </button>
                  ))}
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
                    词典暂未收录「{searchQuery.trim()}」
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

      {/* Main Focal Row: Today's Single Memory Hero + Timed Micro-Sessions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Focal Anchor: Today's Memory Task */}
        <div className="lg:col-span-7 rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4]">
              {remainingSessionCards > 0 ? '上次未完成的碎片复习' : '今天的记忆任务'}
            </p>
            {remainingSessionCards > 0 && activeSession ? (
              <>
                <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                  还有 <span className="font-mono-num">{remainingSessionCards}</span> 张记忆卡待续
                </h2>
                <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                  {activeSession.durationMin} 分钟碎片复习已自动保存进度 · 已完成{' '}
                  <span className="font-mono-num">
                    {activeSession.completedIds.length}/{activeSession.cardIds.length}
                  </span>{' '}
                  张
                </p>
              </>
            ) : (
              <>
                <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                  {dueTotal > 0 ? (
                    <>
                      <span className="font-mono-num">{dueTotal}</span> 张待复习的记忆卡
                    </>
                  ) : (
                    '今日到期卡片已全部复习完'
                  )}
                </h2>
                <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                  {dueTotal > 0
                    ? '按记忆曲线自动排好顺序 · 随时可暂停，下次回来接着背'
                    : '做得很好！随时可以挑 1 分钟巩固几张高频口诀，或查一条新知识点。'}
                </p>
              </>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {remainingSessionCards > 0 ? (
              <button
                type="button"
                onClick={onResumeActiveSession}
                className="min-h-[48px] px-6 py-2.5 rounded-2xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>继续上次复习</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartDueReview()}
                className="min-h-[48px] px-6 py-2.5 rounded-2xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <span>{dueTotal > 0 ? '开始复习' : '自由巩固记忆卡'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('knowledge')}
              className="min-h-[48px] px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              翻翻知识词典
            </button>
          </div>
        </div>

        {/* Right: "现在有多少时间？" Micro-Session Picker */}
        <div className="lg:col-span-5 rounded-3xl bg-[#EEF5F4] dark:bg-[#132226] border border-[#D4E6E3] dark:border-[#1E353A] p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4]">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>现在有多少时间？</span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              等公交、交班间隙、睡前几分钟，选一档立刻开始，中断自动保留进度。
            </p>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {MICRO_SESSION_PRESETS.map((preset) => (
              <button
                key={preset.minutes}
                type="button"
                onClick={() => onStartTimedSession(preset.minutes)}
                className="min-h-[86px] rounded-2xl bg-white dark:bg-[#131C21] border border-transparent hover:border-[#0E746D] dark:hover:border-[#5EEAD4] p-3 text-left flex flex-col justify-between transition-colors shadow-2xs"
              >
                <span className="font-mono-num text-base font-bold text-slate-900 dark:text-slate-50">
                  {preset.label}
                </span>
                <div>
                  <p className="text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4]">
                    {preset.subtitle}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                    约 {preset.cardLimit} 张
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Middle Row: Continue Last Study + Quick Shortcuts */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Continue Last Study & Course Companion */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
              继续上次学习
            </h2>
            <span className="text-xs text-slate-400 dark:text-slate-500 inline-flex items-center gap-1 min-w-0">
              <GraduationCap className="w-3.5 h-3.5 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
              <span className="truncate">
                跟学：{profile.currentCourseSubject ?? '基础知识'} ·{' '}
                {profile.currentCourseChapter ?? '循环系统'}
              </span>
            </span>
          </div>

          {lastEntry ? (
            <button
              type="button"
              onClick={() => onOpenKnowledgeEntry(lastEntry.id)}
              className="w-full text-left rounded-2xl bg-[#F6F9F9] dark:bg-[#0E171B] hover:bg-[#EEF5F4] dark:hover:bg-[#132629] p-4 transition-colors flex items-center justify-between gap-4"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] text-[#0E746D] dark:text-[#5EEAD4]">
                  {lastEntry.subject} · {lastEntry.chapter}
                </p>
                <p className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {lastEntry.title}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                  {lastEntry.summary}
                </p>
              </div>
              <span className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#131C21] text-xs font-semibold text-[#0E746D] dark:text-[#5EEAD4] inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
                <span>接着看</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </button>
          ) : null}

          {/* 3 Clean Quick Function Shortcuts */}
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab('knowledge')}
              className="min-h-[58px] rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] px-3 py-2.5 flex items-center gap-2.5 text-left transition-colors"
            >
              <BookOpen className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  知识词典
                </p>
                <p className="text-[11px] text-slate-400 truncate">随手秒查</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigatePractice('mistakes')}
              className="min-h-[58px] rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] px-3 py-2.5 flex items-center gap-2.5 text-left transition-colors"
            >
              <Camera className="w-4 h-4 text-[#0E746D] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  拍题拆解
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  {mistakes.filter((m) => !m.mastered).length} 道待补
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenStarredKnowledge}
              className="min-h-[58px] rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-[#0E746D] dark:hover:border-[#5EEAD4] px-3 py-2.5 flex items-center gap-2.5 text-left transition-colors"
            >
              <Bookmark className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  我的收藏
                </p>
                <p className="text-[11px] text-slate-400 truncate tabular-nums">
                  {starredTotal} 条重点
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Right: Quiet Exam Countdown + 4-Subject Memory Overview */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#0E746D] dark:text-[#5EEAD4]" aria-hidden="true" />
                <span>
                  距离 {currentTrack.name}（{currentTrack.code}）
                </span>
              </p>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-50">
                  {daysLeft}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  天 · 目标 {profile.examDate}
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
                    if (e.target.value) onExamDateChange(e.target.value);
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
                改考期
              </button>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                四科记忆分布
              </span>
              <span className="text-slate-400 tabular-nums">共 {cards.length} 张卡</span>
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
                  <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                    待复习 {stat.dueCards} · {stat.masteryPercent}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0E746D] dark:bg-[#2DD4BF] transition-all duration-300"
                    style={{ width: `${Math.max(6, stat.masteryPercent)}%` }}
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
