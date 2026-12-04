export type NursingSubject = '基础知识' | '相关专业知识' | '专业知识' | '专业实践能力';

export const NURSING_SUBJECTS: NursingSubject[] = [
  '基础知识',
  '相关专业知识',
  '专业知识',
  '专业实践能力',
];

export type ShiftMode = 'off' | 'day' | 'night';

export type FsrsRatingKey = 'Again' | 'Hard' | 'Good' | 'Easy';

export type CardKind = 'concept' | 'cloze' | 'comparison';

export type MicroSessionMinutes = 1 | 3 | 5;

export interface SerializedFsrsCard {
  due: string;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string;
}

export type ContentVerificationStatus = 'builtin' | 'ai-unverified' | 'user-verified';

export interface KnowledgeComparison {
  versus: string;
  distinction: string;
}

export interface KnowledgeEntry {
  id: string;
  title: string;
  aliases: string[];
  subject: NursingSubject;
  chapter: string;
  summary: string;
  keyPoints: string[];
  mnemonic: string;
  comparisons: KnowledgeComparison[];
  sourceRefs: string[];
  verificationStatus: ContentVerificationStatus;
  relatedEntryIds: string[];
  starred?: boolean;
  createdAt: string;
}

export interface CardComparisonPair {
  titleA: string;
  titleB: string;
  rows: Array<{
    aspect: string;
    a: string;
    b: string;
  }>;
}

export interface StudyFlashcard {
  id: string;
  subject: NursingSubject;
  chapter: string;
  cardKind?: CardKind;
  knowledgeEntryId?: string;
  front: string;
  back: string;
  clozeText?: string;
  comparisonPair?: CardComparisonPair;
  mnemonic: string;
  linkNote: string;
  starred?: boolean;
  source?: 'seed' | 'mistake' | 'notes' | 'dictionary';
  verificationStatus?: ContentVerificationStatus;
  createdAt: string;
  fsrs: SerializedFsrsCard;
}

export interface ActiveReviewSession {
  durationMin: MicroSessionMinutes;
  cardIds: string[];
  completedIds: string[];
  startedAt: string;
}

export interface FourSubjectLink {
  basic: string;
  related: string;
  professional: string;
  practice: string;
}

export interface MistakeRecord {
  id: string;
  title: string;
  subject: NursingSubject;
  chapter: string;
  knowledgeEntryId?: string;
  questionExtract: string;
  correctAnswer: string;
  trapAnalysis: string;
  fourSubjectLink: FourSubjectLink;
  mnemonic: string;
  flashcardFront: string;
  flashcardBack: string;
  mastered: boolean;
  addedToDeck: boolean;
  verificationStatus?: ContentVerificationStatus;
  createdAt: string;
}

export interface CaseVital {
  label: string;
  value: string;
  abnormal: boolean;
}

export interface CaseQuestion {
  id: string;
  stem: string;
  options: string[];
  correctIndex: number;
  socraticHint: string;
  explanation: string;
  mnemonic: string;
}

export interface ClinicalCase {
  id: string;
  title: string;
  department: string;
  subject: NursingSubject;
  vignette: string;
  vitals: CaseVital[];
  keyClues: string[];
  questions: CaseQuestion[];
  source?: 'seed' | 'ai';
  verificationStatus?: ContentVerificationStatus;
}

export interface PodcastLine {
  speaker: string;
  text: string;
}

export interface PodcastEpisode {
  id: string;
  title: string;
  subject: NursingSubject;
  durationLabel: string;
  summary: string;
  keyTakeaways: string[];
  lines: PodcastLine[];
  listened?: boolean;
  source?: 'seed' | 'ai';
  verificationStatus?: ContentVerificationStatus;
}

export interface DailyProgress {
  dateKey: string;
  cardsReviewed: number;
  casesCompleted: number;
  mistakesAnalyzed: number;
  podcastsListened: number;
}

export type ExamTrackId = 'junior' | 'nurse' | 'supervisor';

export interface StudyProfile {
  examTrack: ExamTrackId;
  examDate: string; // YYYY-MM-DD
  shiftMode: ShiftMode;
  streakDays: number;
  lastActiveDate: string;
  darkMode: boolean;
  currentCourseSubject?: NursingSubject;
  currentCourseChapter?: string;
  lastStudiedEntryId?: string;
  lastStudiedAt?: string;
}
