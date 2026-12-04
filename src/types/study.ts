export type NursingSubject = '基础知识' | '相关专业知识' | '专业知识' | '专业实践能力';

export const NURSING_SUBJECTS: NursingSubject[] = [
  '基础知识',
  '相关专业知识',
  '专业知识',
  '专业实践能力',
];

export type ShiftMode = 'off' | 'day' | 'night';

export type FsrsRatingKey = 'Again' | 'Hard' | 'Good' | 'Easy';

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

export interface StudyFlashcard {
  id: string;
  subject: NursingSubject;
  chapter: string;
  front: string;
  back: string;
  mnemonic: string;
  linkNote: string;
  starred?: boolean;
  source?: 'seed' | 'mistake' | 'notes';
  verificationStatus?: ContentVerificationStatus;
  createdAt: string;
  fsrs: SerializedFsrsCard;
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
}
