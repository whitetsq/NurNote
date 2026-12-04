import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  Circle,
  Headphones,
  Stethoscope,
} from 'lucide-react';
import type {
  DailyProgress,
  MistakeRecord,
  NursingSubject,
  ShiftMode,
  StudyFlashcard,
  StudyProfile,
} from '../types/study';
import { computeSubjectMastery, getDueCards } from '../utils/fsrsEngine';
import {
  computeDailyCompletionPercent,
  EXAM_TRACKS,
  getDaysUntilExam,
  identifyWeakestSubject,
  SHIFT_GOALS,
} from '../utils/studyStats';

export type AppTab = 'today' | 'cards' | 'mistakes' | 'cases';

interface TodayViewProps {
  profile: StudyProfile;
  cards: StudyFlashcard[];
  mistakes: MistakeRecord[];
  daily: DailyProgress;
  onShiftChange: (mode: ShiftMode) => void;
  onExamDateChange: (date: string) => void;
  onNavigate: (tab: AppTab, subject?: NursingSubject) => void;
  onOpenAudio: () => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  profile,
  cards,
  mistakes,
  daily,
  onShiftChange,
  onExamDateChange,
  onNavigate,
  onOpenAudio,
}) => {
  const [editingDate, setEditingDate] = useState(false);
  const [showTracks, setShowTracks] = useState(false);
  const currentTrack =
    EXAM_TRACKS.find((t) => t.id === profile.examTrack) ?? EXAM_TRACKS[0];
  const now = new Date();
  const goal = SHIFT_GOALS[profile.shiftMode];
  const completionPct = computeDailyCompletionPercent(daily, profile.shiftMode);
  const daysLeft = getDaysUntilExam(profile.examDate, now);
  const dueTotal = getDueCards(cards, now).length;
  const subjectStats = computeSubjectMastery(cards, now);
  const weakest = identifyWeakestSubject(cards, mistakes, now);

  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completionPct / 100);

  const tasks = [
    {
      id: 'cards',
      title: `刷 ${goal.cardTarget} 张抗遗忘口诀闪卡`,
      subtitle: `今日待复习 ${dueTotal} 张 · 已完成 ${daily.cardsReviewed}/${goal.cardTarget}`,
      done: daily.cardsReviewed >= goal.cardTarget,
      icon: BookOpen,
      actionLabel: daily.cardsReviewed >= goal.cardTarget ? '继续巩固' : '开始刷卡',
      onClick: () => onNavigate('cards'),
    },
    {
      id: 'cases',
      title: `精练 ${goal.caseTarget} 套 A3/A4 临床病例`,
      subtitle: `盯异常指标抓题眼 · 已完成 ${daily.casesCompleted}/${goal.caseTarget}`,
      done: daily.casesCompleted >= goal.caseTarget,
      icon: Stethoscope,
      actionLabel: '进入病例',
      onClick: () => onNavigate('cases'),
    },
    {
      id: 'podcast',
      title: '耳边听学 · 磨耳朵听 1 期串讲',
      subtitle: `通勤离线朗读配字幕 · 已完成 ${daily.podcastsListened}/${goal.podcastTarget}`,
      done: daily.podcastsListened >= goal.podcastTarget,
      icon: Headphones,
      actionLabel: '打开听学',
      onClick: onOpenAudio,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top hero summary row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Daily Progress + Shift Selector */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                一次过四科 · 连续打卡 <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">{profile.streakDays}</span> 天
              </p>
              <h1 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
                今日轻备考计划
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {goal.subtitle}（{goal.durationHint}）
              </p>
            </div>

            {/* Compact SVG completion ring */}
            <div className="relative shrink-0 w-[92px] h-[92px] flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 92 92" aria-hidden="true">
                <circle
                  cx="46"
                  cy="46"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="7"
                  className="text-slate-100 dark:text-slate-800"
                />
                <circle
                  cx="46"
                  cy="46"
                  r={ringRadius}
                  fill="none"
                  stroke="#0E746D"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-300"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono-num text-lg font-bold text-slate-900 dark:text-slate-50">
                  {completionPct}%
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">今日完成</span>
              </div>
            </div>
          </div>

          {/* Balanced 3-metric daily summary strip */}
          <div className="mt-5 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-[#F6F9F9] dark:bg-[#0E171B] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">今日刷卡</p>
              <p className="mt-1 font-mono-num text-base font-bold text-slate-900 dark:text-slate-100">
                {daily.cardsReviewed}
                <span className="text-xs font-normal text-slate-400">/{goal.cardTarget}</span>
              </p>
            </div>
            <div className="rounded-xl bg-[#F6F9F9] dark:bg-[#0E171B] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">病例精练</p>
              <p className="mt-1 font-mono-num text-base font-bold text-slate-900 dark:text-slate-100">
                {daily.casesCompleted}
                <span className="text-xs font-normal text-slate-400">/{goal.caseTarget}</span>
              </p>
            </div>
            <div className="rounded-xl bg-[#F6F9F9] dark:bg-[#0E171B] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">磨耳朵听学</p>
              <p className="mt-1 font-mono-num text-base font-bold text-slate-900 dark:text-slate-100">
                {daily.podcastsListened}
                <span className="text-xs font-normal text-slate-400">/{goal.podcastTarget}</span>
              </p>
            </div>
          </div>

          {/* Shift mode segmented control */}
          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800/80">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                按今日班次调节强度
              </span>
              <div
                role="group"
                aria-label="班次复习强度切换"
                className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80"
              >
                {(['night', 'day', 'off'] as ShiftMode[]).map((mode) => {
                  const cfg = SHIFT_GOALS[mode];
                  const active = profile.shiftMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onShiftChange(mode)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#4FD1C5] shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {cfg.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Exam Countdown + Weakest Subject Focal Card */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="rounded-2xl bg-[#EEF5F4] dark:bg-[#132226] border border-[#D4E6E3] dark:border-[#1E353A] p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#0E746D] dark:text-[#5EEAD4]">
                  <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {currentTrack.name}（{currentTrack.code}）
                  </span>
                </div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="font-mono-num text-3xl font-bold text-slate-900 dark:text-slate-50">
                    {daysLeft}
                  </span>
                  <span className="text-sm text-slate-600 dark:text-slate-300">天倒计时</span>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  目标日期 {profile.examDate}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                {editingDate ? (
                  <div className="flex flex-col items-end gap-1.5">
                    <label htmlFor="exam-date-input" className="sr-only">
                      选择考试日期
                    </label>
                    <input
                      id="exam-date-input"
                      type="date"
                      value={profile.examDate}
                      onChange={(e) => {
                        if (e.target.value) onExamDateChange(e.target.value);
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131C21] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => setEditingDate(false)}
                      className="text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] min-h-[36px] px-2"
                    >
                      完成
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowTracks((v) => !v)}
                      aria-expanded={showTracks}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 bg-white/80 dark:bg-[#131C21]/80 hover:bg-white dark:hover:bg-[#131C21] transition-colors whitespace-nowrap"
                    >
                      {showTracks ? '收起级别' : '切换级别'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingDate(true)}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] bg-white/80 dark:bg-[#131C21]/80 hover:bg-white dark:hover:bg-[#131C21] transition-colors whitespace-nowrap"
                    >
                      改考期
                    </button>
                  </div>
                )}
              </div>
            </div>

            {showTracks && (
              <div className="pt-3 border-t border-[#D4E6E3] dark:border-[#1E353A] space-y-2">
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  报考级别模式（当前支持初级护师，后续可扩展其他护理职称）
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {EXAM_TRACKS.map((track) => (
                    <div
                      key={track.id}
                      className={`rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                        track.available
                          ? 'bg-white dark:bg-[#131C21] text-slate-900 dark:text-slate-100 border border-[#0E746D]/40'
                          : 'bg-white/40 dark:bg-[#0D161A]/50 text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="font-semibold">{track.name}</span>
                        <span className="ml-1.5 opacity-80">{track.description}</span>
                      </div>
                      <span
                        className={`shrink-0 font-medium ${
                          track.available ? 'text-[#0E746D] dark:text-[#5EEAD4]' : ''
                        }`}
                      >
                        {track.available ? '使用中' : '待拓展'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex-1 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                薄弱科目优先突破
              </p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {weakest.subject}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {weakest.reason}
              </p>
            </div>
            <div className="mt-4 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('cards', weakest.subject)}
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-sm font-medium hover:bg-[#0B5E58] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <span>定向刷该科闪卡</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('mistakes')}
                aria-label="拍照拆解题目"
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>拍题拆解</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-column grid: Daily Checklist + 4-Subject Mastery Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Daily Light Checklist */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              今日碎片任务
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {goal.label}模式 · {goal.durationHint}
            </span>
          </div>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
            {tasks.map((task) => {
              const Icon = task.icon;
              return (
                <div
                  key={task.id}
                  className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        task.done
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {task.done ? (
                          <CheckCircle2
                            className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <Circle
                            className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {task.title}
                        </p>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate pl-6">
                        {task.subtitle}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={task.onClick}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium text-[#0E746D] dark:text-[#5EEAD4] bg-[#EEF5F4] dark:bg-[#16292D] hover:bg-[#DFEEEC] dark:hover:bg-[#1D353A] transition-colors whitespace-nowrap shrink-0"
                  >
                    {task.actionLabel}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* 4-Subject FSRS Review Progress */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#131C21] border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                四科复习进度
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                基于 FSRS 复习估算 · 非考试正确率
              </p>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
              共 <span className="font-mono-num">{cards.length}</span> 张卡
            </span>
          </div>

          <div className="mt-4 space-y-4">
            {subjectStats.map((stat) => {
              const mistakeCount = mistakes.filter(
                (m) => m.subject === stat.subject && !m.mastered
              ).length;
              return (
                <button
                  key={stat.subject}
                  type="button"
                  onClick={() => onNavigate('cards', stat.subject)}
                  className="w-full text-left group block rounded-xl p-2 -mx-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 group-hover:text-[#0E746D] dark:group-hover:text-[#5EEAD4] transition-colors">
                      {stat.subject}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      待刷 {stat.dueCards} · {mistakeCount > 0 ? `错题 ${mistakeCount} · ` : ''}
                      <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                        {stat.masteryPercent}%
                      </strong>
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        stat.masteryPercent < 30
                          ? 'bg-amber-600'
                          : 'bg-[#0E746D] dark:bg-[#2DD4BF]'
                      }`}
                      style={{ width: `${Math.max(6, stat.masteryPercent)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
