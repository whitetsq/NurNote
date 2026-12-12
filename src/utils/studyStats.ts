import type {
  DailyProgress,
  ExamTrackId,
  MistakeRecord,
  NursingSubject,
  ShiftMode,
  StudyFlashcard,
} from '../types/study';
import { computeSubjectMastery, type SubjectMasteryStat } from './fsrsEngine';

export interface ExamTrackConfig {
  id: ExamTrackId;
  name: string;
  code: string;
  available: boolean;
  description: string;
}

export const EXAM_TRACKS: ExamTrackConfig[] = [
  {
    id: 'junior',
    name: '初级护师',
    code: '203 · 四科滚动',
    available: true,
    description: '基础知识 · 相关专业 · 专业知识 · 专业实践能力',
  },
  {
    id: 'nurse',
    name: '护士执业资格',
    code: '护考 · 待拓展',
    available: false,
    description: '专业实务 · 实践能力（后续版本开放）',
  },
  {
    id: 'supervisor',
    name: '主管护师',
    code: '368 · 待拓展',
    available: false,
    description: '中级职称四科与专科亚专业（后续版本开放）',
  },
];

export interface ShiftGoalConfig {
  mode: ShiftMode;
  label: string;
  subtitle: string;
  durationHint: string;
  cardTarget: number;
  caseTarget: number;
  podcastTarget: number;
}

export const SHIFT_GOALS: Record<ShiftMode, ShiftGoalConfig> = {
  night: {
    mode: 'night',
    label: '夜班极简',
    subtitle: '下夜班不硬熬，保住连续打卡手感',
    durationHint: '约 5 分钟',
    cardTarget: 5,
    caseTarget: 1,
    podcastTarget: 1,
  },
  day: {
    mode: 'day',
    label: '白班通勤',
    subtitle: '午休+地铁碎片时间稳步推进四科',
    durationHint: '约 12 分钟',
    cardTarget: 10,
    caseTarget: 1,
    podcastTarget: 1,
  },
  off: {
    mode: 'off',
    label: '休班冲刺',
    subtitle: '集中攻克易错病例与薄弱章节',
    durationHint: '约 25 分钟',
    cardTarget: 20,
    caseTarget: 2,
    podcastTarget: 1,
  },
};

export function getTodayDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function dailyForDate(daily: DailyProgress, dateKey: string): DailyProgress {
  return daily.dateKey === dateKey ? daily : {
    dateKey, cardsReviewed: 0, casesCompleted: 0, mistakesAnalyzed: 0, podcastsListened: 0,
  };
}

export function getDaysUntilExam(examDateStr: string, now: Date = new Date()): number {
  const target = new Date(`${examDateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return 0;
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = target.getTime() - todayStart.getTime();
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

export function computeDailyCompletionPercent(
  progress: DailyProgress,
  shiftMode: ShiftMode
): number {
  const goal = SHIFT_GOALS[shiftMode];
  const cardRatio = Math.min(1, progress.cardsReviewed / goal.cardTarget);
  const caseRatio = Math.min(1, progress.casesCompleted / goal.caseTarget);
  const podcastRatio = Math.min(1, progress.podcastsListened / goal.podcastTarget);
  // Weighted: flashcards 55%, case study 30%, audio listen 15%
  return Math.round((cardRatio * 0.55 + caseRatio * 0.3 + podcastRatio * 0.15) * 100);
}

export function updateStreakOnActivity(
  currentStreak: number,
  lastActiveDate: string,
  todayKey: string
): { streakDays: number; lastActiveDate: string } {
  if (lastActiveDate === todayKey) {
    return { streakDays: Math.max(1, currentStreak), lastActiveDate: todayKey };
  }
  const prev = new Date(`${lastActiveDate}T00:00:00`);
  const curr = new Date(`${todayKey}T00:00:00`);
  const diffDays = Math.round((curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 1) {
    return { streakDays: currentStreak + 1, lastActiveDate: todayKey };
  }
  return { streakDays: 1, lastActiveDate: todayKey };
}

export interface WeakSubjectInsight {
  subject: NursingSubject;
  reason: string;
  stat: SubjectMasteryStat;
  unmasteredMistakes: number;
}

export function identifyWeakestSubject(
  cards: StudyFlashcard[],
  mistakes: MistakeRecord[],
  now: Date = new Date()
): WeakSubjectInsight {
  const stats = computeSubjectMastery(cards, now);
  const scored = stats.map((stat) => {
    const unmasteredMistakes = mistakes.filter(
      (m) => m.subject === stat.subject && !m.mastered
    ).length;
    // Lower mastery + more mistakes + more lapses = higher priority
    const weaknessScore =
      (100 - stat.masteryPercent) + unmasteredMistakes * 18 + stat.lapseCount * 10;
    return { stat, unmasteredMistakes, weaknessScore };
  });

  scored.sort((a, b) => b.weaknessScore - a.weaknessScore);
  const top = scored[0];

  let reason = `当前掌握度 ${top.stat.masteryPercent}%，待复习 ${top.stat.dueCards} 张`;
  if (top.unmasteredMistakes > 0) {
    reason = `仍有 ${top.unmasteredMistakes} 道未攻克错题 · 掌握度 ${top.stat.masteryPercent}%`;
  } else if (top.stat.lapseCount > 0) {
    reason = `近期遗忘 ${top.stat.lapseCount} 次 · 建议优先回炉巩固`;
  }

  return {
    subject: top.stat.subject,
    reason,
    stat: top.stat,
    unmasteredMistakes: top.unmasteredMistakes,
  };
}
