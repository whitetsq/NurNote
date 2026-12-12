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

export type ContentVerificationStatus =
  | 'builtin'
  | 'ai-unverified'
  | 'user-verified'
  | 'external-beta';

export interface ExternalKnowledgeSource {
  title: string;
  attribution?: string;
  license?: string;
  url?: string;
  license_url?: string;
  adaptation?: string;
  status_checked_on?: string;
  status_url?: string;
  reuse_status?: string;
}

export interface ExternalEvidenceRef {
  source: string;
  pages: number[];
  locator: string;
  id: string;
  body_sha256: string;
}

export type ExternalLifecycleStatus = 'active' | 'paused' | 'revoked' | 'superseded';

export type ExternalSubjectClassificationSource = 'explicit' | 'inferred';

export interface ExternalRevocationEntry {
  id: string;
  target?: 'fact' | 'card';
  reason?: string;
  superseded_by?: string;
  revoked_at?: string;
}

export interface ExternalSyllabusEvidence {
  mapping_status?: string;
  page?: number;
  row_id?: string;
  subject_anchor_row?: string;
  [key: string]: unknown;
}

export interface ExternalRevisionPolicy {
  canonical_sha256?: string;
  fact_revision?: string;
  missing_ids?: string;
  origin_record_sha256?: string;
  [key: string]: unknown;
}

export interface ExternalKnowledgeFact {
  id: string;
  revision: number;
  source_revision?: number;
  candidate_id: string;
  candidate_path: string[];
  requirement: string;
  statement: string;
  evidence_refs: ExternalEvidenceRef[];
  origin_record_sha256: string;
  review_status: string;
  exam_alignment: string;
  distribution: string;
  production_release_status: string;
  subject?: NursingSubject;
  subject_code?: string;
  exam_subjects?: NursingSubject[];
  exam_subject?: NursingSubject;
  syllabus_evidence?: ExternalSyllabusEvidence;
  status?: ExternalLifecycleStatus;
  lifecycle_status?: ExternalLifecycleStatus;
  revoked_reason?: string;
  superseded_by?: string;
  package_id?: string;
  package_series?: string;
  schema_version?: string;
}

export interface ExternalKnowledgeCardInput {
  id: string;
  fact_id: string;
  type: string;
  front: string;
  back: string;
  revision: number;
  feedback_enabled?: boolean;
  exam_subjects?: NursingSubject[];
  exam_subject?: NursingSubject;
  status?: ExternalLifecycleStatus;
  lifecycle_status?: ExternalLifecycleStatus;
  revoked_reason?: string;
  superseded_by?: string;
}

export interface ExternalFeedbackContract {
  fields: string[];
  categories: string[];
  privacy: string;
}

export type ExternalPackageInstallSource = 'bundled' | 'manual' | 'controlled-url';

export interface ExternalSyllabusNode {
  id: string;
  parent_id?: string | null;
  level?: 'discipline' | 'chapter' | 'topic' | 'point' | string;
  title: string;
  code?: string;
  requirement?: string;
  exam_subjects?: NursingSubject[];
  order?: number;
  revision?: number;
}

export interface ExternalQuizQuestion {
  id: string;
  fact_id?: string;
  candidate_id?: string;
  question_type?: 'A1' | 'A2' | 'A3' | 'A4' | 'B1' | 'mcq' | string;
  stem: string;
  options: string[];
  correct_index?: number;
  correct_answer?: string;
  explanation?: string;
  exam_subjects?: NursingSubject[];
  revision?: number;
  review_status?: string;
  production_release_status?: string;
}

export interface ExternalClinicalCaseItem {
  id: string;
  candidate_id?: string;
  fact_ids?: string[];
  title: string;
  department?: string;
  exam_subjects?: NursingSubject[];
  vignette: string;
  questions?: ExternalQuizQuestion[];
  revision?: number;
  review_status?: string;
  production_release_status?: string;
}

export interface ExternalKnowledgePackageInput {
  schema_version: string;
  package_id: string;
  package_family?: string;
  package_series?: string;
  release_sequence?: number;
  previous_package_sha256?: string | null;
  snapshot_kind?: string;
  revision_policy?: ExternalRevisionPolicy;
  date: string;
  language: string;
  target_exam?: string;
  purpose?: string;
  notice: string;
  production_release_status: string;
  source_queue_sha256?: string;
  package_sha256: string;
  counts?: {
    facts?: number;
    cards?: number;
    distinct_candidate_ids?: number;
    syllabus_nodes?: number;
    questions?: number;
    cases?: number;
    by_section?: Record<string, number>;
    by_subject?: Record<string, number>;
    [key: string]: unknown;
  };
  sources: Record<string, ExternalKnowledgeSource>;
  facts: ExternalKnowledgeFact[];
  cards: ExternalKnowledgeCardInput[];
  /** Forward-compatible optional collections for future full syllabus, MCQ, and case packs */
  syllabus_nodes?: ExternalSyllabusNode[];
  questions?: ExternalQuizQuestion[];
  cases?: ExternalClinicalCaseItem[];
  revoked_fact_ids?: string[];
  revoked_card_ids?: string[];
  revocations?: ExternalRevocationEntry[];
  feedback_contract?: ExternalFeedbackContract;
}

export interface ImportedExternalPackageMeta {
  package_id: string;
  package_family?: string;
  package_series?: string;
  release_sequence?: number;
  previous_package_sha256?: string;
  snapshot_kind?: string;
  revision_policy?: ExternalRevisionPolicy;
  schema_version: string;
  date: string;
  language: string;
  target_exam?: string;
  purpose?: string;
  notice: string;
  production_release_status: string;
  source_queue_sha256?: string;
  package_sha256?: string;
  verified_sha256?: string;
  integrity_note?: string;
  installedFrom?: ExternalPackageInstallSource;
  counts: {
    facts: number;
    cards: number;
    distinct_candidate_ids: number;
    syllabus_nodes?: number;
    questions?: number;
    cases?: number;
    by_section: Record<string, number>;
    by_subject?: Record<string, number>;
  };
  feedback_contract: ExternalFeedbackContract;
  importedAt: string;
  updatedAt: string;
}

export interface ExternalCardMeta {
  /** Raw upstream card ID (unprefixed), used in feedback export & cross-package matching */
  externalCardId?: string;
  packageId: string;
  packageSeries?: string;
  releaseSequence?: number;
  schemaVersion: string;
  factId: string;
  cardType: string;
  revision: number;
  factRevision: number;
  sourceRevision?: number;
  originRecordSha256: string;
  candidateId: string;
  candidatePath: string[];
  requirement: string;
  reviewStatus: string;
  examAlignment: string;
  distribution: string;
  productionReleaseStatus: string;
  feedbackEnabled: boolean;
  /** All exam subjects associated with this card (supports multi-subject membership) */
  examSubjects?: NursingSubject[];
  /** Explicit subjects declared directly on the card record itself (separated from fact-derived subjects) */
  cardExplicitSubjects?: NursingSubject[];
  /** Syllabus subject code such as ①/②/③/④ preserved from upstream fact */
  subjectCode?: string;
  /** Syllabus mapping evidence preserved from upstream fact */
  syllabusEvidence?: ExternalSyllabusEvidence;
  /** Explicit from package vs keyword-inferred fallback for legacy beta-0.1 data */
  subjectClassificationSource?: ExternalSubjectClassificationSource;
  /** Upstream lifecycle status */
  lifecycleStatus?: ExternalLifecycleStatus;
  revokedReason?: string;
  revokedAt?: string;
  supersededBy?: string;
  /** True when a revision materially changed the answer and user should relearn */
  needsRelearn?: boolean;
  previousBack?: string;
  revisionUpdatedAt?: string;
  revisionChangeNote?: string;
}

export interface KnowledgeFeedbackRecord {
  id: string;
  card_id: string;
  fact_id?: string;
  package_id?: string;
  schema_version?: string;
  revision: number;
  origin_record_sha256: string;
  category: string;
  comment: string;
  card_paused: boolean;
  original_summary: {
    front: string;
    back: string;
    statement?: string;
    candidate_id?: string;
    candidate_path?: string[];
    subject: NursingSubject;
    chapter: string;
  };
  created_at: string;
}

export interface ExternalKnowledgeStore {
  packages: ImportedExternalPackageMeta[];
  sources: Record<string, ExternalKnowledgeSource>;
  facts: Record<string, ExternalKnowledgeFact>;
  feedbacks: KnowledgeFeedbackRecord[];
  /** Optional forward-compatible collections persisted alongside facts/cards */
  syllabusNodes?: Record<string, ExternalSyllabusNode>;
  questions?: Record<string, ExternalQuizQuestion>;
  cases?: Record<string, ExternalClinicalCaseItem>;
}

export interface ComparisonRow {
  aspect: string;
  a: string;
  b: string;
}

export interface KnowledgeComparison {
  /** Legacy short heading (optional when titleA/titleB are present) */
  versus?: string;
  /** Legacy one-line summary (optional when rows are present) */
  distinction?: string;
  /** Structured side-by-side comparison fields */
  titleA?: string;
  titleB?: string;
  rows?: ComparisonRow[];
}

export interface MedicalSource {
  title: string;
  organization: string;
  version: string;
  publishedAt?: string;
  url?: string;
  doi?: string;
  recommendation?: string;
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
  /** Distinct clinical guideline update note when exam textbook口径 differs from current clinical practice */
  clinicalUpdate?: string;
  /** Optional explicit cloze sentence with {{...}} blanks for cloze card generation */
  suggestedCloze?: string;
  comparisons: KnowledgeComparison[];
  /** Genuine textbook/guideline citations only; leave empty for unverified personal notes */
  sourceRefs: string[];
  /** Structured clinical guideline / textbook metadata for audited entries */
  medicalSources?: MedicalSource[];
  /** Provenance label such as "用户听课笔记 · 循环系统" (separate from citations) */
  originNote?: string;
  /** Optional ISO date of last content audit/review */
  reviewedAt?: string;
  verificationStatus: ContentVerificationStatus;
  relatedEntryIds: string[];
  starred?: boolean;
  createdAt: string;
}

export interface CardComparisonPair {
  titleA: string;
  titleB: string;
  rows: ComparisonRow[];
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
  suspended?: boolean;
  suspendedReason?: string;
  suspendedAt?: string;
  source?: 'seed' | 'mistake' | 'notes' | 'dictionary' | 'external-pack';
  verificationStatus?: ContentVerificationStatus;
  externalMeta?: ExternalCardMeta;
  createdAt: string;
  fsrs: SerializedFsrsCard;
}

export interface ActiveReviewSession {
  durationMin: MicroSessionMinutes;
  cardIds: string[];
  completedIds: string[];
  /** Cards already moved to queue tail once on Again; prevents infinite same-session loops */
  requeuedIds?: string[];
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
