import { detectPatientPrivacyRisk } from '../schemas/aiSchemas';
import { ExternalKnowledgePackageInputSchema } from '../schemas/externalKnowledgeSchema';
import {
  NURSING_SUBJECTS,
  type ActiveReviewSession,
  type ExternalCardMeta,
  type ExternalFeedbackContract,
  type ExternalKnowledgeCardInput,
  type ExternalKnowledgeFact,
  type ExternalKnowledgePackageInput,
  type ExternalKnowledgeSource,
  type ExternalKnowledgeStore,
  type ExternalLifecycleStatus,
  type ExternalPackageInstallSource,
  type ExternalSubjectClassificationSource,
  type ImportedExternalPackageMeta,
  type KnowledgeFeedbackRecord,
  type NursingSubject,
  type StudyFlashcard,
} from '../types/study';
import {
  canonicalJsonStringify,
  SHA256_INTEGRITY_DISCLAIMER,
  verifyExternalPackageIntegrity,
} from './canonicalSha256';
import { canAutoReview, createStudyFlashcard, isCardDue } from './fsrsEngine';
import {
  estimateUtf8Bytes,
  formatStorageBytes,
  MAX_EXTERNAL_IMPORT_BYTES,
} from './studyStorage';

export const EXTERNAL_CARD_ID_PREFIX = 'ext::';

export const DEFAULT_FEEDBACK_CONTRACT: ExternalFeedbackContract = {
  fields: ['card_id', 'revision', 'origin_record_sha256', 'category', 'comment'],
  categories: ['疑似知识错误', '证据不足', '考纲不符', '表述不清', '重复', '体验问题'],
  privacy: '不要输入真实患者资料；学习反馈不视为医学审核通过。',
};

/**
 * Optional controlled-distribution URL (private signed link or internal endpoint).
 * Public builds intentionally leave this unset so private beta packs stay separated from public code.
 */
export function getControlledKnowledgePackUrl(): string | null {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const raw = metaEnv?.VITE_CONTROLLED_KNOWLEDGE_PACK_URL?.trim();
    if (!raw) return null;
    if (raw.startsWith('https://') || raw.startsWith('http://') || raw.startsWith('/')) {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export function createEmptyExternalKnowledgeStore(): ExternalKnowledgeStore {
  return {
    packages: [],
    sources: {},
    facts: {},
    feedbacks: [],
  };
}

export function makeNamespacedExternalCardId(rawCardId: string): string {
  const trimmed = rawCardId.trim();
  return trimmed.startsWith(EXTERNAL_CARD_ID_PREFIX)
    ? trimmed
    : `${EXTERNAL_CARD_ID_PREFIX}${trimmed}`;
}

export function stripExternalCardIdPrefix(cardId: string): string {
  return cardId.startsWith(EXTERNAL_CARD_ID_PREFIX)
    ? cardId.slice(EXTERNAL_CARD_ID_PREFIX.length)
    : cardId;
}

export function getExternalUpstreamCardId(card: StudyFlashcard): string {
  return card.externalMeta?.externalCardId ?? stripExternalCardIdPrefix(card.id);
}

export function derivePackageSeries(
  packageId: string,
  explicitSeries?: string,
  packageFamily?: string
): string {
  if (explicitSeries && explicitSeries.trim()) {
    return explicitSeries.trim();
  }
  if (packageFamily && packageFamily.trim()) {
    return packageFamily.trim();
  }
  const trimmed = packageId.trim();
  if (!trimmed) return '';
  // Strip trailing date + version + optional prerelease suffix (e.g., `-20261211-v02-preview1` or `-v0.2-rc1`)
  const stripped = trimmed
    .replace(/-\d{8}-v\d+(?:\.\d+)*(?:-(?:preview|alpha|beta|rc)[.-]?\d*)?$/i, '')
    .replace(/-v\d+(?:\.\d+)*(?:-(?:preview|alpha|beta|rc)[.-]?\d*)?$/i, '')
    .replace(/-\d{8}$/, '');
  return stripped || trimmed;
}

export function isCardRevoked(card: StudyFlashcard): boolean {
  const status = card.externalMeta?.lifecycleStatus;
  return status === 'revoked' || status === 'superseded';
}

export function isCardUnavailableForStudy(card: StudyFlashcard): boolean {
  return Boolean(card.suspended) || isCardRevoked(card);
}

export type ExternalImportErrorCode =
  | 'PACKAGE_TOO_LARGE'
  | 'INVALID_JSON'
  | 'SCHEMA_INVALID'
  | 'SHA256_MISSING'
  | 'SHA256_FORMAT_INVALID'
  | 'SHA256_MISMATCH'
  | 'BUILTIN_OR_USER_ID_CONFLICT'
  | 'CROSS_PACKAGE_ID_CONFLICT'
  | 'VERSION_DOWNGRADE'
  | 'SAME_REVISION_CONFLICT'
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'STORAGE_WRITE_ERROR';

export type ParseExternalPackageResult =
  | {
      ok: true;
      data: ExternalKnowledgePackageInput;
      computedSha256: string;
      integrityNote: string;
      rawByteLength: number;
    }
  | { ok: false; code: ExternalImportErrorCode; error: string };

export function parseExternalKnowledgePackage(rawJsonText: string): ParseExternalPackageResult {
  const rawByteLength = estimateUtf8Bytes(rawJsonText);
  if (rawByteLength > MAX_EXTERNAL_IMPORT_BYTES) {
    return {
      ok: false,
      code: 'PACKAGE_TOO_LARGE',
      error: `知识包文件体积过大（${formatStorageBytes(
        rawByteLength
      )}），超过单次导入上限 ${formatStorageBytes(MAX_EXTERNAL_IMPORT_BYTES)}，已拒绝导入。`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return {
      ok: false,
      code: 'INVALID_JSON',
      error: '文件不是有效的 JSON 格式，请检查是否选择了正确的外部知识库数据包。',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      code: 'SCHEMA_INVALID',
      error: '外部知识库数据包根节点必须是 JSON 对象，已拒绝导入。',
    };
  }

  const rawRecord = parsed as Record<string, unknown>;

  // 1. Structural & referential Zod validation
  const validated = ExternalKnowledgePackageInputSchema.safeParse(rawRecord);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0];
    const pathLabel = firstIssue?.path?.length ? `（${firstIssue.path.join('.')}）` : '';
    return {
      ok: false,
      code: 'SCHEMA_INVALID',
      error: firstIssue
        ? `外部知识库结构校验未通过${pathLabel}：${firstIssue.message}`
        : '外部知识库数据包结构校验未通过，未导入。',
    };
  }

  // 2. Canonical JSON SHA-256 integrity verification over exact raw JSON payload (before any write)
  const integrity = verifyExternalPackageIntegrity(rawRecord);
  if (!integrity.ok) {
    return {
      ok: false,
      code: integrity.code,
      error: integrity.error,
    };
  }

  return {
    ok: true,
    data: validated.data,
    computedSha256: integrity.computedSha256,
    integrityNote: integrity.note,
    rawByteLength,
  };
}

const VALID_SUBJECT_SET = new Set<string>(NURSING_SUBJECTS);

function normalizeExplicitSubjects(
  arr?: NursingSubject[],
  single?: NursingSubject
): NursingSubject[] {
  const out: NursingSubject[] = [];
  if (Array.isArray(arr)) {
    for (const s of arr) {
      if (VALID_SUBJECT_SET.has(s) && !out.includes(s)) {
        out.push(s);
      }
    }
  }
  if (single && VALID_SUBJECT_SET.has(single) && !out.includes(single)) {
    out.push(single);
  }
  return out;
}

/**
 * Heuristic fallback mapping for legacy beta-0.1 records that do not include explicit `exam_subjects`.
 * Callers must mark the resulting subject classification as `inferred`.
 */
export function inferExternalFactSubject(fact: ExternalKnowledgeFact): NursingSubject {
  const aspect = fact.candidate_path[fact.candidate_path.length - 1] ?? '';
  const joined = fact.candidate_path.join(' ');

  if (
    /(?:护理措施|护理评估|手卫生|手的消毒|操作|隔离|术前护理|术后护理|健康教育|卧位|饮食护理)/.test(
      aspect
    ) ||
    /(?:手卫生|手的消毒|基础护理学)/.test(joined)
  ) {
    return '专业实践能力';
  }
  if (/(?:辅助检查|治疗要点|治疗原则|用药|药物|实验室检查|诊断要点)/.test(aspect)) {
    return '相关专业知识';
  }
  if (/(?:病因|发病机制|病理|生理变化|解剖|生长发育|概述|定义)/.test(aspect)) {
    return '基础知识';
  }
  return '专业知识';
}

export interface ResolvedExternalSubjects {
  primarySubject: NursingSubject;
  subjects: NursingSubject[];
  subjectSource: ExternalSubjectClassificationSource;
}

/**
 * Resolves exam subjects for an external card/fact:
 * 1) Uses direct `exam_subjects` / `exam_subject` declared by the knowledge pack (`explicit`, supports multi-subject).
 * 2) Falls back to deterministic keyword inference for legacy beta-0.1 packages (`inferred`).
 */
export function resolveExternalSubjects(
  fact: ExternalKnowledgeFact,
  card?: Pick<ExternalKnowledgeCardInput, 'exam_subjects' | 'exam_subject'>
): ResolvedExternalSubjects {
  const fromCard = normalizeExplicitSubjects(card?.exam_subjects, card?.exam_subject);
  if (fromCard.length > 0) {
    return {
      primarySubject: fromCard[0],
      subjects: fromCard,
      subjectSource: 'explicit',
    };
  }

  const fromFact = normalizeExplicitSubjects(
    fact.exam_subjects,
    fact.exam_subject ?? fact.subject
  );
  if (fromFact.length > 0) {
    return {
      primarySubject: fromFact[0],
      subjects: fromFact,
      subjectSource: 'explicit',
    };
  }

  const inferred = inferExternalFactSubject(fact);
  return {
    primarySubject: inferred,
    subjects: [inferred],
    subjectSource: 'inferred',
  };
}

/**
 * Backward-compatible alias returning primary subject.
 */
export function mapExternalFactToSubject(fact: ExternalKnowledgeFact): NursingSubject {
  return resolveExternalSubjects(fact).primarySubject;
}

export function getExternalSection(path: string[]): string {
  return path[0] || '未分类学科';
}

export function getExternalChapter(path: string[]): string {
  return path[1] || '未分章节';
}

export function getExternalTopic(path: string[]): string {
  return path[2] || path[1] || '通用主题';
}

export function getExternalAspect(path: string[]): string {
  return path[3] || path[path.length - 1] || '核心要点';
}

export function formatExternalChapter(candidatePath: string[]): string {
  const section = candidatePath[0];
  const topic = candidatePath[2] || candidatePath[1];
  if (section && topic) {
    return `${section} · ${topic}`;
  }
  return candidatePath.join(' · ') || '外置知识库';
}

export function formatReviewStatusLabel(status: string): string {
  if (status === 'assistant_source_window_checked_independent_review_pending') {
    return '待独立专业审核';
  }
  if (status === 'verified' || status === 'approved') return '已审核';
  return '待审核';
}

export function formatExamAlignmentLabel(alignment: string): string {
  return alignment === 'confirmed' || alignment === 'candidate_confirmed'
    ? '考点已确认' : '候选考点待确认';
}

export function formatReleaseStatusLabel(status: string): string {
  if (status === 'blocked') {
    return '正式发布阻断';
  }
  if (status === 'released' || status === 'approved') {
    return '可发布';
  }
  return status;
}

export function formatLifecycleStatusLabel(status?: ExternalLifecycleStatus): string {
  if (status === 'revoked') return '已撤回';
  if (status === 'superseded') return '已替代撤回';
  if (status === 'paused') return '上游已暂停';
  return '有效';
}

export function isProductionReleaseBlocked(status?: string): boolean {
  return !status || status === 'blocked';
}

function computePackageCounts(
  pkg: ExternalKnowledgePackageInput
): ImportedExternalPackageMeta['counts'] {
  const distinctCandidates = new Set<string>();
  const bySection: Record<string, number> = {};
  const bySubject: Record<string, number> = {};
  for (const fact of pkg.facts) {
    distinctCandidates.add(fact.candidate_id);
    const sec = getExternalSection(fact.candidate_path);
    bySection[sec] = (bySection[sec] ?? 0) + 1;
    const resolved = resolveExternalSubjects(fact);
    bySubject[resolved.primarySubject] = (bySubject[resolved.primarySubject] ?? 0) + 1;
  }
  return {
    facts: pkg.facts.length,
    cards: pkg.cards.length,
    distinct_candidate_ids: distinctCandidates.size,
    ...(pkg.syllabus_nodes?.length ? { syllabus_nodes: pkg.syllabus_nodes.length } : {}),
    ...(pkg.questions?.length ? { questions: pkg.questions.length } : {}),
    ...(pkg.cases?.length ? { cases: pkg.cases.length } : {}),
    by_section: bySection,
    by_subject: pkg.counts?.by_subject ?? bySubject,
  };
}

function normalizeLifecycle(
  status?: ExternalLifecycleStatus,
  lifecycleStatus?: ExternalLifecycleStatus
): ExternalLifecycleStatus {
  return lifecycleStatus ?? status ?? 'active';
}

function normalizeTextForSubstanceCheck(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[。．.！!？?；;，,]+$/g, '');
}

/**
 * Detects whether an updated card/fact underwent a substantive answer change
 * (beyond whitespace or trailing punctuation edits).
 */
export function isSubstantiveAnswerChange(
  prevBack: string,
  nextBack: string,
  prevStatement?: string,
  nextStatement?: string
): boolean {
  if (normalizeTextForSubstanceCheck(prevBack) !== normalizeTextForSubstanceCheck(nextBack)) {
    return true;
  }
  if (
    prevStatement !== undefined &&
    nextStatement !== undefined &&
    normalizeTextForSubstanceCheck(prevStatement) !== normalizeTextForSubstanceCheck(nextStatement)
  ) {
    return true;
  }
  return false;
}

function factSemanticFingerprint(fact: ExternalKnowledgeFact): string {
  return canonicalJsonStringify({
    id: fact.id,
    revision: fact.revision,
    source_revision: fact.source_revision ?? null,
    candidate_id: fact.candidate_id,
    candidate_path: fact.candidate_path,
    requirement: fact.requirement,
    statement: fact.statement,
    evidence_refs: fact.evidence_refs,
    origin_record_sha256: fact.origin_record_sha256,
    review_status: fact.review_status,
    exam_alignment: fact.exam_alignment,
    distribution: fact.distribution,
    production_release_status: fact.production_release_status,
    subject: fact.subject ?? null,
    subject_code: fact.subject_code ?? null,
    exam_subjects: normalizeExplicitSubjects(fact.exam_subjects, fact.exam_subject ?? fact.subject),
    syllabus_evidence: fact.syllabus_evidence ?? null,
    lifecycle: normalizeLifecycle(fact.status, fact.lifecycle_status),
    revoked_reason: fact.revoked_reason ?? '',
    superseded_by: fact.superseded_by ?? '',
  });
}

/**
 * Semantic fingerprint of a card's OWN fields only (excluding derived metadata from its linked fact).
 * Separating card own-content from linked fact metadata allows a linked fact revision bump
 * (e.g., adding syllabus/exam_subjects metadata) to refresh the card's derived classification
 * without triggering a false SAME_REVISION_CONFLICT when the card's Q&A and card.revision are unchanged.
 */
function existingCardOwnSemanticFingerprint(
  card: StudyFlashcard,
  incomingHasCardExplicitSubjects: boolean
): string {
  const meta = card.externalMeta;
  const existingCardOwnSubjects =
    meta?.cardExplicitSubjects !== undefined
      ? meta.cardExplicitSubjects
      : incomingHasCardExplicitSubjects && meta?.subjectClassificationSource === 'explicit'
        ? meta.examSubjects ?? []
        : [];
  return canonicalJsonStringify({
    id: getExternalUpstreamCardId(card),
    fact_id: meta?.factId ?? '',
    type: meta?.cardType ?? 'basic',
    front: card.front,
    back: card.back,
    revision: meta?.revision ?? 1,
    feedback_enabled: meta?.feedbackEnabled ?? true,
    card_exam_subjects: existingCardOwnSubjects,
    lifecycle: meta?.lifecycleStatus ?? 'active',
    revoked_reason: meta?.revokedReason ?? '',
    superseded_by: meta?.supersededBy ?? '',
  });
}

function incomingCardOwnSemanticFingerprint(
  card: ExternalKnowledgeCardInput,
  resolvedLifecycle: ExternalLifecycleStatus,
  resolvedRevokedReason: string,
  resolvedSupersededBy: string
): string {
  const cardExplicit = normalizeExplicitSubjects(card.exam_subjects, card.exam_subject);
  return canonicalJsonStringify({
    id: card.id,
    fact_id: card.fact_id,
    type: card.type,
    front: card.front,
    back: card.back,
    revision: card.revision,
    feedback_enabled: card.feedback_enabled !== false,
    card_exam_subjects: cardExplicit,
    lifecycle: resolvedLifecycle,
    revoked_reason: resolvedRevokedReason,
    superseded_by: resolvedSupersededBy,
  });
}

interface ParsedVersionSpec {
  numbers: number[];
  prereleaseRank: number; // alpha=1, beta=2, preview=3, rc=4, stable=5
  prereleaseNum: number;
}

const PRERELEASE_RANK: Record<string, number> = {
  alpha: 1,
  beta: 2,
  preview: 3,
  rc: 4,
};

function parseVersionSegment(text: string): ParsedVersionSpec | null {
  const m = text.match(/(\d+(?:\.\d+)*)(?:-(alpha|beta|preview|rc)[.-]?(\d*))?$/i);
  if (!m) return null;
  const numbers = m[1].split('.').map((part) => Number.parseInt(part, 10));
  const tag = m[2]?.toLowerCase();
  const prereleaseRank = tag ? (PRERELEASE_RANK[tag] ?? 3) : 5;
  const prereleaseNum = m[3] ? Number.parseInt(m[3], 10) : 0;
  return { numbers, prereleaseRank, prereleaseNum };
}

function compareTuples(a: number[], b: number[]): number {
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

function compareParsedVersionSpecs(a: ParsedVersionSpec | null, b: ParsedVersionSpec | null): number {
  if (!a || !b) return 0;
  const numCmp = compareTuples(a.numbers, b.numbers);
  if (numCmp !== 0) return numCmp;
  if (a.prereleaseRank !== b.prereleaseRank) {
    return a.prereleaseRank > b.prereleaseRank ? 1 : -1;
  }
  if (a.prereleaseNum !== b.prereleaseNum) {
    return a.prereleaseNum > b.prereleaseNum ? 1 : -1;
  }
  return 0;
}

function parsePackageIdVersion(packageId: string): ParsedVersionSpec | null {
  const m = packageId.match(/-v(\d+(?:\.\d+)*(?:-(?:alpha|beta|preview|rc)[.-]?\d*)?)$/i);
  if (!m) return null;
  return parseVersionSegment(m[1]);
}

/**
 * Compares two packages in the same series:
 * Returns -1 if `incoming` is strictly older than `latest` (downgrade),
 * 0 if equal, 1 if strictly newer.
 *
 * Precedence:
 * 1. Explicit SHA-256 chain (`previous_package_sha256`)
 * 2. Monotonic `release_sequence`
 * 3. `schema_version` semantic tuple + prerelease rank
 * 4. `package_id` version segment (supports `-previewN` / `-rcN`)
 * 5. ISO `date`
 */
export function comparePackageVersionOrder(
  incoming: Pick<
    ExternalKnowledgePackageInput,
    | 'package_id'
    | 'schema_version'
    | 'date'
    | 'release_sequence'
    | 'previous_package_sha256'
    | 'package_sha256'
  >,
  latest: Pick<
    ImportedExternalPackageMeta,
    | 'package_id'
    | 'schema_version'
    | 'date'
    | 'release_sequence'
    | 'previous_package_sha256'
    | 'package_sha256'
    | 'verified_sha256'
  >,
  incomingVerifiedSha256?: string
): number {
  if (incoming.package_id === latest.package_id) return 0;

  const latestSha = (latest.verified_sha256 ?? latest.package_sha256 ?? '').toLowerCase();
  const incomingSha = (incomingVerifiedSha256 ?? incoming.package_sha256 ?? '').toLowerCase();
  const incomingPrevSha = (incoming.previous_package_sha256 ?? '').toLowerCase();
  const latestPrevSha = (latest.previous_package_sha256 ?? '').toLowerCase();

  // 1. Explicit hash-chain ancestry
  if (incomingPrevSha && latestSha && incomingPrevSha === latestSha) {
    return 1;
  }
  if (latestPrevSha && incomingSha && latestPrevSha === incomingSha) {
    return -1;
  }

  // 2. Explicit monotonic release_sequence when both declare it
  if (
    typeof incoming.release_sequence === 'number' &&
    typeof latest.release_sequence === 'number' &&
    incoming.release_sequence !== latest.release_sequence
  ) {
    return incoming.release_sequence > latest.release_sequence ? 1 : -1;
  }

  // 3. Compare schema_version numeric + prerelease suffix (e.g., knowledge-beta-0.2 vs knowledge-beta-0.1)
  const cmpSchema = compareParsedVersionSpecs(
    parseVersionSegment(incoming.schema_version),
    parseVersionSegment(latest.schema_version)
  );
  if (cmpSchema !== 0) return cmpSchema;

  // 4. Compare package_id version segment (`-v02-preview1` vs `-v01`, `-v02` vs `-v02-preview1`)
  const cmpPkgVer = compareParsedVersionSpecs(
    parsePackageIdVersion(incoming.package_id),
    parsePackageIdVersion(latest.package_id)
  );
  if (cmpPkgVer !== 0) return cmpPkgVer;

  // 5. Compare YYYY-MM-DD date string
  if (incoming.date && latest.date && incoming.date !== latest.date) {
    return incoming.date > latest.date ? 1 : -1;
  }

  return 0;
}

export interface ExternalPackageMergeSummary {
  packageId: string;
  packageSeries: string;
  schemaVersion: string;
  verifiedSha256?: string;
  integrityNote: string;
  isUpdate: boolean;
  idempotent: boolean;
  addedCards: number;
  updatedCards: number;
  unchangedCards: number;
  relearnFlaggedCards: number;
  revokedCards: number;
  addedFacts: number;
  updatedFacts: number;
  unchangedFacts: number;
  totalSources: number;
  distinctCandidateIds: number;
}

export type ExternalPackageMergeResult =
  | {
      ok: true;
      nextCards: StudyFlashcard[];
      nextExternalKnowledge: ExternalKnowledgeStore;
      nextActiveSession: ActiveReviewSession | null;
      summary: ExternalPackageMergeSummary;
    }
  | {
      ok: false;
      code: ExternalImportErrorCode;
      error: string;
    };

function stripUnavailableFromSession(
  session: ActiveReviewSession | null | undefined,
  cards: StudyFlashcard[]
): ActiveReviewSession | null {
  if (!session) return null;
  const availableIds = new Set(cards.filter(canAutoReview).map((c) => c.id));
  const nextCardIds = session.cardIds.filter((id) => availableIds.has(id));
  const validSet = new Set(nextCardIds);
  const nextCompleted = session.completedIds.filter((id) => validSet.has(id));
  const nextRequeued = (session.requeuedIds ?? []).filter((id) => validSet.has(id));
  if (nextCardIds.length === 0 || nextCompleted.length >= nextCardIds.length) {
    return null;
  }
  return {
    ...session,
    cardIds: nextCardIds,
    completedIds: nextCompleted,
    requeuedIds: nextRequeued,
  };
}

/**
 * Atomically validates and incrementally merges an external JSON knowledge package.
 *
 * Guarantees:
 * - Zero partial writes: ALL version, conflict, namespace, and cross-package checks run BEFORE mutating any output.
 * - Strict fact & card revision monotonicity (downgrades rejected; same-revision different-content rejected; same-revision identical-content idempotent).
 * - Dedicated `ext::` card ID namespace + collision guard preventing any overwrite of built-in or user-created cards.
 * - Cross-package series isolation preventing unrelated packages from hijacking existing external IDs.
 * - Supports upstream revocations/supersedings/pauses and flags substantive answer revisions for relearning while preserving FSRS history, stars, pauses, and feedback.
 */
export function mergeExternalKnowledgePackage(
  currentCards: StudyFlashcard[],
  currentStore: ExternalKnowledgeStore | undefined,
  pkg: ExternalKnowledgePackageInput,
  now: Date = new Date(),
  options: {
    verifiedSha256?: string;
    integrityNote?: string;
    activeSession?: ActiveReviewSession | null;
    installedFrom?: ExternalPackageInstallSource;
  } = {}
): ExternalPackageMergeResult {
  const nowIso = now.toISOString();
  const baseStore: ExternalKnowledgeStore = currentStore ?? createEmptyExternalKnowledgeStore();
  const incomingSeries = derivePackageSeries(
    pkg.package_id,
    pkg.package_series,
    pkg.package_family
  );
  const verifiedSha256 = options.verifiedSha256 ?? pkg.package_sha256;
  const integrityNote = options.integrityNote ?? SHA256_INTEGRITY_DISCLAIMER;

  // === PRE-FLIGHT 1: Build indexes of existing cards & packages ===
  const nonExternalCardIds = new Set<string>();
  const existingExternalByUpstreamId = new Map<string, { index: number; card: StudyFlashcard }>();

  currentCards.forEach((card, index) => {
    if (card.source === 'external-pack') {
      const upstreamId = getExternalUpstreamCardId(card);
      existingExternalByUpstreamId.set(upstreamId, { index, card });
      existingExternalByUpstreamId.set(card.id, { index, card });
    } else {
      nonExternalCardIds.add(card.id);
    }
  });

  // === PRE-FLIGHT 2: Package-level version monotonicity within same series ===
  const existingSameSeriesPackages = baseStore.packages.filter(
    (p) => derivePackageSeries(p.package_id, p.package_series, p.package_family) === incomingSeries
  );
  const latestSameSeriesPkg = existingSameSeriesPackages[0];
  if (latestSameSeriesPkg) {
    const orderCmp = comparePackageVersionOrder(pkg, latestSameSeriesPkg, verifiedSha256);
    if (orderCmp < 0) {
      return {
        ok: false,
        code: 'VERSION_DOWNGRADE',
        error: `版本回退已被拒绝：传入知识包 ${pkg.package_id}（${pkg.schema_version}）低于当前已导入版本 ${latestSameSeriesPkg.package_id}（${latestSameSeriesPkg.schema_version}），不能用旧版本覆盖新版本。`,
      };
    }
  }

  // Collect explicit revocation maps from package
  const revokedFactReasons = new Map<
    string,
    { status: 'revoked' | 'superseded'; reason?: string; supersededBy?: string; revokedAt?: string }
  >();
  const revokedCardReasons = new Map<
    string,
    { status: 'revoked' | 'superseded'; reason?: string; supersededBy?: string; revokedAt?: string }
  >();

  for (const factId of pkg.revoked_fact_ids ?? []) {
    revokedFactReasons.set(factId, {
      status: 'revoked',
      reason: '上游知识库已撤回该知识事实',
      revokedAt: nowIso,
    });
  }
  for (const cardId of pkg.revoked_card_ids ?? []) {
    revokedCardReasons.set(cardId, {
      status: 'revoked',
      reason: '上游知识库已撤回该学习卡片',
      revokedAt: nowIso,
    });
  }
  for (const entry of pkg.revocations ?? []) {
    const info = {
      status: (entry.superseded_by ? 'superseded' : 'revoked') as 'revoked' | 'superseded',
      reason: entry.reason ?? '上游知识库已撤回',
      supersededBy: entry.superseded_by,
      revokedAt: entry.revoked_at ?? nowIso,
    };
    if (entry.target === 'fact') {
      revokedFactReasons.set(entry.id, info);
    } else if (entry.target === 'card') {
      revokedCardReasons.set(entry.id, info);
    } else {
      // Auto-target both maps if target omitted
      revokedFactReasons.set(entry.id, info);
      revokedCardReasons.set(entry.id, info);
    }
  }

  // === PRE-FLIGHT 3: Validate EVERY incoming fact for cross-package conflicts & revision monotonicity ===
  const incomingFactMap = new Map<string, ExternalKnowledgeFact>();
  let addedFacts = 0;
  let updatedFacts = 0;
  let unchangedFacts = 0;

  for (const rawFact of pkg.facts) {
    const revEntry = revokedFactReasons.get(rawFact.id);
    const effectiveLifecycle: ExternalLifecycleStatus =
      revEntry?.status ?? normalizeLifecycle(rawFact.status, rawFact.lifecycle_status);
    const taggedFact: ExternalKnowledgeFact = {
      ...rawFact,
      lifecycle_status: effectiveLifecycle,
      revoked_reason: rawFact.revoked_reason ?? revEntry?.reason,
      superseded_by: rawFact.superseded_by ?? revEntry?.supersededBy,
      package_id: pkg.package_id,
      package_series: incomingSeries,
      schema_version: pkg.schema_version,
    };

    const existingFact = baseStore.facts[taggedFact.id];
    if (existingFact) {
      const existingSeries = derivePackageSeries(
        existingFact.package_id ?? '',
        existingFact.package_series
      );
      if (existingSeries && incomingSeries && existingSeries !== incomingSeries) {
        return {
          ok: false,
          code: 'CROSS_PACKAGE_ID_CONFLICT',
          error: `跨包 ID 冲突：知识事实 "${taggedFact.id}" 已归属于知识库系列 "${existingSeries}"，禁止被不同系列知识包 "${incomingSeries}" 覆盖。`,
        };
      }

      if (taggedFact.revision < existingFact.revision) {
        return {
          ok: false,
          code: 'VERSION_DOWNGRADE',
          error: `知识事实版本回退被拒绝："${taggedFact.id}" 传入 revision=${taggedFact.revision} 低于本地版本 revision=${existingFact.revision}，已中止导入。`,
        };
      }

      if (taggedFact.revision === existingFact.revision) {
        const isPackageRevocation =
          Boolean(revEntry) &&
          existingFact.lifecycle_status !== effectiveLifecycle;
        const baselineTaggedFact: ExternalKnowledgeFact = isPackageRevocation
          ? {
              ...taggedFact,
              lifecycle_status: existingFact.lifecycle_status,
              revoked_reason: existingFact.revoked_reason,
              superseded_by: existingFact.superseded_by,
            }
          : taggedFact;

        if (factSemanticFingerprint(existingFact) !== factSemanticFingerprint(baselineTaggedFact)) {
          return {
            ok: false,
            code: 'SAME_REVISION_CONFLICT',
            error: `同版本内容冲突：知识事实 "${taggedFact.id}"（revision=${taggedFact.revision}）与本地已导入内容不一致，请先递增 fact revision 后再发布更新包。`,
          };
        }
        if (isPackageRevocation) {
          updatedFacts += 1;
        } else {
          unchangedFacts += 1;
        }
      } else {
        updatedFacts += 1;
      }
    } else {
      addedFacts += 1;
    }

    incomingFactMap.set(taggedFact.id, taggedFact);
  }

  // === PRE-FLIGHT 4: Validate EVERY incoming card for namespace collisions, cross-package conflicts & revision monotonicity ===
  interface PreparedCardAction {
    kind: 'add' | 'update' | 'unchanged';
    existingIndex?: number;
    existingCard?: StudyFlashcard;
    incoming: ExternalKnowledgeCardInput;
    fact: ExternalKnowledgeFact;
    existingFact?: ExternalKnowledgeFact;
    effectiveLifecycle: ExternalLifecycleStatus;
    revokedReason?: string;
    revokedAt?: string;
    supersededBy?: string;
  }

  const cardActions: PreparedCardAction[] = [];

  for (const extCard of pkg.cards) {
    const namespacedId = makeNamespacedExternalCardId(extCard.id);

    // Protect built-in & user-created cards against BOTH raw and namespaced ID collisions
    if (nonExternalCardIds.has(extCard.id) || nonExternalCardIds.has(namespacedId)) {
      return {
        ok: false,
        code: 'BUILTIN_OR_USER_ID_CONFLICT',
        error: `ID 冲突：外部卡片 "${extCard.id}" 与内置或用户自建卡片 ID 冲突，禁止覆盖现有卡片，已中止导入。`,
      };
    }

    const fact = incomingFactMap.get(extCard.fact_id) ?? baseStore.facts[extCard.fact_id];
    if (!fact) {
      return {
        ok: false,
        code: 'SCHEMA_INVALID',
        error: `学习卡片 "${extCard.id}" 引用的知识事实 "${extCard.fact_id}" 不存在，已中止导入。`,
      };
    }

    const factLifecycle = normalizeLifecycle(fact.status, fact.lifecycle_status);
    const cardRevEntry = revokedCardReasons.get(extCard.id);
    const factRevEntry = revokedFactReasons.get(fact.id);

    let effectiveLifecycle: ExternalLifecycleStatus = normalizeLifecycle(
      extCard.status,
      extCard.lifecycle_status
    );
    let revokedReason = extCard.revoked_reason;
    let supersededBy = extCard.superseded_by;
    let revokedAt: string | undefined;

    if (cardRevEntry) {
      effectiveLifecycle = cardRevEntry.status;
      revokedReason = revokedReason ?? cardRevEntry.reason;
      supersededBy = supersededBy ?? cardRevEntry.supersededBy;
      revokedAt = cardRevEntry.revokedAt ?? nowIso;
    } else if (factRevEntry || factLifecycle === 'revoked' || factLifecycle === 'superseded') {
      effectiveLifecycle =
        factRevEntry?.status ??
        (factLifecycle === 'superseded' ? 'superseded' : 'revoked');
      revokedReason = revokedReason ?? factRevEntry?.reason ?? fact.revoked_reason;
      supersededBy = supersededBy ?? factRevEntry?.supersededBy ?? fact.superseded_by;
      revokedAt = factRevEntry?.revokedAt ?? nowIso;
    } else if (effectiveLifecycle === 'active' && factLifecycle === 'paused') {
      effectiveLifecycle = 'paused';
    } else if (effectiveLifecycle === 'revoked' || effectiveLifecycle === 'superseded') {
      revokedAt = nowIso;
    }

    const existingMatch = existingExternalByUpstreamId.get(extCard.id);
    const existingFact = baseStore.facts[extCard.fact_id];

    if (existingMatch) {
      const existingCard = existingMatch.card;
      const prevMeta = existingCard.externalMeta;
      const existingSeries = derivePackageSeries(
        prevMeta?.packageId ?? '',
        prevMeta?.packageSeries
      );

      if (existingSeries && incomingSeries && existingSeries !== incomingSeries) {
        return {
          ok: false,
          code: 'CROSS_PACKAGE_ID_CONFLICT',
          error: `跨包 ID 冲突：学习卡片 "${extCard.id}" 已归属于知识库系列 "${existingSeries}"，禁止被不同系列知识包 "${incomingSeries}" 覆盖。`,
        };
      }

      const prevCardRev = prevMeta?.revision ?? 1;
      if (extCard.revision < prevCardRev) {
        return {
          ok: false,
          code: 'VERSION_DOWNGRADE',
          error: `学习卡片版本回退被拒绝："${extCard.id}" 传入 revision=${extCard.revision} 低于本地版本 revision=${prevCardRev}，已中止导入。`,
        };
      }

      if (prevMeta?.factId && prevMeta.factId !== extCard.fact_id && extCard.revision <= prevCardRev) {
        return {
          ok: false,
          code: 'CROSS_PACKAGE_ID_CONFLICT',
          error: `卡片关联冲突：学习卡片 "${extCard.id}" 在同版本 revision=${extCard.revision} 下修改了关联事实 ID（${prevMeta.factId} → ${extCard.fact_id}），已拒绝导入。`,
        };
      }

      if (extCard.revision === prevCardRev) {
        const incomingCardExplicit = normalizeExplicitSubjects(
          extCard.exam_subjects,
          extCard.exam_subject
        );
        const existingFp = existingCardOwnSemanticFingerprint(
          existingCard,
          incomingCardExplicit.length > 0
        );
        const prevLifecycle = prevMeta?.lifecycleStatus ?? 'active';
        const isPackageRevocation =
          Boolean(cardRevEntry || factRevEntry) && prevLifecycle !== effectiveLifecycle;
        const incomingFp = incomingCardOwnSemanticFingerprint(
          extCard,
          isPackageRevocation ? prevLifecycle : effectiveLifecycle,
          isPackageRevocation ? prevMeta?.revokedReason ?? '' : revokedReason ?? '',
          isPackageRevocation ? prevMeta?.supersededBy ?? '' : supersededBy ?? ''
        );
        if (existingFp !== incomingFp) {
          return {
            ok: false,
            code: 'SAME_REVISION_CONFLICT',
            error: `同版本内容冲突：学习卡片 "${extCard.id}"（revision=${extCard.revision}）与本地已导入内容不一致，请先递增 card revision 后再导入。`,
          };
        }

        // Card's own Q&A/content is identical at the same card revision.
        // Allow derived classification/metadata refresh when the linked fact upgraded or package revoked it.
        const linkedFactUpgraded = fact.revision > (prevMeta?.factRevision ?? 1);
        const resolvedForCheck = resolveExternalSubjects(fact, extCard);
        const derivedSubjectsChanged =
          linkedFactUpgraded &&
          (existingCard.subject !== resolvedForCheck.primarySubject ||
            prevMeta?.subjectClassificationSource !== resolvedForCheck.subjectSource ||
            JSON.stringify(prevMeta?.examSubjects ?? []) !==
              JSON.stringify(resolvedForCheck.subjects));
        const needsLegacyNamespaceMigration = !existingCard.id.startsWith(EXTERNAL_CARD_ID_PREFIX);
        cardActions.push({
          kind:
            linkedFactUpgraded ||
            derivedSubjectsChanged ||
            isPackageRevocation ||
            needsLegacyNamespaceMigration
              ? 'update'
              : 'unchanged',
          existingIndex: existingMatch.index,
          existingCard,
          incoming: extCard,
          fact,
          existingFact,
          effectiveLifecycle,
          revokedReason,
          revokedAt,
          supersededBy,
        });
      } else {
        cardActions.push({
          kind: 'update',
          existingIndex: existingMatch.index,
          existingCard,
          incoming: extCard,
          fact,
          existingFact,
          effectiveLifecycle,
          revokedReason,
          revokedAt,
          supersededBy,
        });
      }
    } else {
      cardActions.push({
        kind: 'add',
        incoming: extCard,
        fact,
        existingFact,
        effectiveLifecycle,
        revokedReason,
        revokedAt,
        supersededBy,
      });
    }
  }

  // Store provenance locally. Never trust ownership declared by an incoming resource.
  const nextSyllabusNodes = { ...baseStore.syllabusNodes };
  const nextQuestions = { ...baseStore.questions };
  const nextCases = { ...baseStore.cases };
  let futureCollectionsAddedOrUpdated = false;
  type Resource = { id: string; revision?: number; package_series?: string };
  const checkRevision = (old: Resource, item: Resource): ExternalImportErrorCode | null => {
    const { package_series: owner, ...before } = old;
    const { package_series: ignored, ...after } = item;
    const changed = canonicalJsonStringify(before) !== canonicalJsonStringify(after);
    if (owner ? owner !== incomingSeries : changed) return 'CROSS_PACKAGE_ID_CONFLICT';
    if ((item.revision ?? 1) < (old.revision ?? 1)) return 'VERSION_DOWNGRADE';
    if (changed && (item.revision ?? 1) === (old.revision ?? 1)) return 'SAME_REVISION_CONFLICT';
    return null;
  };
  function mergeResources<T extends Resource>(target: Record<string, T>, items: T[] = []) {
    for (const item of items) {
      const old = target[item.id];
      const code = old && checkRevision(old, item);
      if (code) return { ok: false as const, code, error: '扩展资源版本或来源冲突 ' + item.id };
      const next = { ...item, package_series: incomingSeries };
      if (!old || canonicalJsonStringify(old) !== canonicalJsonStringify(next)) {
        target[item.id] = next;
        futureCollectionsAddedOrUpdated = true;
      }
    }
  }
  const resourceError = mergeResources(nextSyllabusNodes, pkg.syllabus_nodes)
    ?? mergeResources(nextQuestions, pkg.questions) ?? mergeResources(nextCases, pkg.cases);
  if (resourceError) return resourceError;
  const resourceIds = new Set<string>();
  for (const item of [...Object.values(nextSyllabusNodes), ...Object.values(nextQuestions),
      ...Object.values(nextCases), ...Object.values(nextCases).flatMap(c => c.questions ?? [])]) {
    if (resourceIds.has(item.id)) {
      return { ok: false, code: 'CROSS_PACKAGE_ID_CONFLICT', error: '扩展资源 ID 冲突 ' + item.id };
    }
    resourceIds.add(item.id);
  }
  for (const c of pkg.cases ?? []) {
    const previous = new Map(baseStore.cases?.[c.id]?.questions?.map(q => [q.id, q]));
    for (const q of c.questions ?? []) {
      const old = previous.get(q.id);
      const code = old && checkRevision({ ...old, package_series: incomingSeries }, q);
      if (code) return { ok: false, code, error: '病例问题版本冲突 ' + q.id };
    }
  }

  // === PRE-FLIGHT 5: Check same package_id tampering (same package_id + different SHA-256 with zero revision bumps) ===
  const samePkgMeta = baseStore.packages.find((p) => p.package_id === pkg.package_id);
  if (
    samePkgMeta &&
    samePkgMeta.verified_sha256 &&
    verifiedSha256 &&
    samePkgMeta.verified_sha256 !== verifiedSha256 &&
    !futureCollectionsAddedOrUpdated &&
    addedFacts === 0 &&
    updatedFacts === 0 &&
    cardActions.every((a) => a.kind === 'unchanged') &&
    revokedCardReasons.size === 0 &&
    revokedFactReasons.size === 0
  ) {
    return {
      ok: false,
      code: 'SAME_REVISION_CONFLICT',
      error: `同包版本冲突：知识包 "${pkg.package_id}" 的内容摘要（SHA-256）已变更，但未递增 package_id 或卡片/事实版本号，已拒绝覆盖。`,
    };
  }

  // === ALL PRE-FLIGHT CHECKS PASSED: Build next immutable state cleanly ===
  const nextSources: Record<string, ExternalKnowledgeSource> = {
    ...baseStore.sources,
    ...pkg.sources,
  };

  const nextFacts: Record<string, ExternalKnowledgeFact> = { ...baseStore.facts };
  for (const [id, fact] of incomingFactMap.entries()) {
    nextFacts[id] = fact;
  }

  // Apply standalone fact revocations (even for facts not repeated in `pkg.facts`)
  for (const [factId, revInfo] of revokedFactReasons.entries()) {
    const existingFact = nextFacts[factId];
    if (existingFact) {
      const existingSeries = derivePackageSeries(
        existingFact.package_id ?? '',
        existingFact.package_series
      );
      if (!existingSeries || existingSeries === incomingSeries) {
        nextFacts[factId] = {
          ...existingFact,
          lifecycle_status: revInfo.status,
          revoked_reason: revInfo.reason ?? existingFact.revoked_reason,
          superseded_by: revInfo.supersededBy ?? existingFact.superseded_by,
        };
      }
    }
  }

  const updatedCardsArray = [...currentCards];
  const newlyCreatedCards: StudyFlashcard[] = [];
  const legacyCardIdRemap = new Map<string, string>();

  let addedCards = 0;
  let updatedCards = 0;
  let unchangedCards = 0;
  let relearnFlaggedCards = 0;
  let revokedCards = 0;

  const totalIncomingCards = cardActions.length;

  cardActions.forEach((action, idx) => {
    const { incoming: extCard, fact, existingFact, effectiveLifecycle } = action;
    const resolvedSubjects = resolveExternalSubjects(fact, extCard);
    const cardExplicitSubjects = normalizeExplicitSubjects(
      extCard.exam_subjects,
      extCard.exam_subject
    );
    const chapter = formatExternalChapter(fact.candidate_path);
    const firstEvidence = fact.evidence_refs[0];
    const sourceTitle = firstEvidence
      ? nextSources[firstEvidence.source]?.title ?? firstEvidence.source
      : '';
    const linkNote = [
      `考点：${fact.candidate_path.join(' / ')}`,
      sourceTitle && firstEvidence
        ? `来源：${sourceTitle}（${firstEvidence.locator}${
            firstEvidence.pages.length ? ` p.${firstEvidence.pages.join(',')}` : ''
          }）`
        : '',
    ]
      .filter(Boolean)
      .join('｜');

    const baseExternalMeta: ExternalCardMeta = {
      externalCardId: extCard.id,
      packageId: pkg.package_id,
      packageSeries: incomingSeries,
      releaseSequence: pkg.release_sequence,
      schemaVersion: pkg.schema_version,
      factId: fact.id,
      cardType: extCard.type,
      revision: extCard.revision,
      factRevision: fact.revision,
      sourceRevision: fact.source_revision,
      originRecordSha256: fact.origin_record_sha256,
      candidateId: fact.candidate_id,
      candidatePath: [...fact.candidate_path],
      requirement: fact.requirement,
      reviewStatus: fact.review_status,
      examAlignment: fact.exam_alignment,
      distribution: fact.distribution,
      productionReleaseStatus: fact.production_release_status,
      feedbackEnabled: extCard.feedback_enabled !== false,
      examSubjects: resolvedSubjects.subjects,
      cardExplicitSubjects,
      subjectCode: fact.subject_code,
      syllabusEvidence: fact.syllabus_evidence,
      subjectClassificationSource: resolvedSubjects.subjectSource,
      lifecycleStatus: effectiveLifecycle,
      revokedReason: action.revokedReason,
      revokedAt: action.revokedAt,
      supersededBy: action.supersededBy,
    };

    if (action.kind === 'add') {
      addedCards += 1;
      if (effectiveLifecycle === 'revoked' || effectiveLifecycle === 'superseded') {
        revokedCards += 1;
      }
      const created = createStudyFlashcard(
        {
          id: makeNamespacedExternalCardId(extCard.id),
          subject: resolvedSubjects.primarySubject,
          chapter,
          cardKind: extCard.type === 'cloze' ? 'cloze' : 'concept',
          front: extCard.front,
          back: extCard.back,
          // Never fabricate medical mnemonics for external knowledge facts
          mnemonic: '',
          linkNote,
          source: 'external-pack',
          verificationStatus: 'external-beta',
          suspended: effectiveLifecycle === 'paused' ? true : undefined,
          externalMeta: baseExternalMeta,
        },
        new Date(now.getTime() - (totalIncomingCards - idx))
      );
      if (effectiveLifecycle === 'paused') {
        created.suspendedReason = action.revokedReason || '上游知识库已暂停此卡';
        created.suspendedAt = nowIso;
      }
      newlyCreatedCards.push(created);
      return;
    }

    const existingIdx = action.existingIndex!;
    const existingCard = action.existingCard!;
    const prevMeta = existingCard.externalMeta;
    const normalizedCardId = existingCard.id.startsWith(EXTERNAL_CARD_ID_PREFIX)
      ? existingCard.id
      : makeNamespacedExternalCardId(extCard.id);
    if (normalizedCardId !== existingCard.id) {
      legacyCardIdRemap.set(existingCard.id, normalizedCardId);
    }

    if (action.kind === 'unchanged') {
      unchangedCards += 1;
      // Preserve exact state (idempotent); backfill namespace/subject metadata if missing from v0.1 migration
      if (
        normalizedCardId !== existingCard.id ||
        !prevMeta?.externalCardId ||
        !prevMeta?.packageSeries ||
        !prevMeta?.examSubjects ||
        !prevMeta?.subjectClassificationSource ||
        prevMeta?.cardExplicitSubjects === undefined
      ) {
        updatedCardsArray[existingIdx] = {
          ...existingCard,
          id: normalizedCardId,
          externalMeta: {
            ...baseExternalMeta,
            needsRelearn: prevMeta?.needsRelearn,
            previousBack: prevMeta?.previousBack,
            revisionUpdatedAt: prevMeta?.revisionUpdatedAt,
            revisionChangeNote: prevMeta?.revisionChangeNote,
          },
        };
      }
      return;
    }

    // action.kind === 'update'
    updatedCards += 1;
    const isNowRevoked = effectiveLifecycle === 'revoked' || effectiveLifecycle === 'superseded';
    const wasRevoked = isCardRevoked(existingCard);
    if (isNowRevoked && !wasRevoked) {
      revokedCards += 1;
    }

    const substantiveChanged =
      !isNowRevoked &&
      isSubstantiveAnswerChange(
        existingCard.back,
        extCard.back,
        existingFact?.statement,
        fact.statement
      );

    let nextFsrs = existingCard.fsrs;
    let needsRelearn = prevMeta?.needsRelearn;
    let previousBack = prevMeta?.previousBack;
    let revisionUpdatedAt = prevMeta?.revisionUpdatedAt;
    let revisionChangeNote = prevMeta?.revisionChangeNote;

    if (substantiveChanged) {
      needsRelearn = true;
      previousBack = existingCard.back;
      revisionUpdatedAt = nowIso;
      revisionChangeNote = '答案内容已实质修订，请重新学习核对后再计入掌握';
      relearnFlaggedCards += 1;

      // Preserve FSRS learning history (`reps`, `lapses`, `last_review`),
      // but bring an already-reviewed card due immediately so it is NOT treated as mastered.
      if (existingCard.fsrs.reps > 0 && new Date(existingCard.fsrs.due).getTime() > now.getTime()) {
        nextFsrs = {
          ...existingCard.fsrs,
          due: nowIso,
        };
      }
    }

    const nextSuspended =
      effectiveLifecycle === 'paused' ? true : existingCard.suspended;
    const nextSuspendedReason =
      effectiveLifecycle === 'paused'
        ? action.revokedReason || existingCard.suspendedReason || '上游知识库已暂停此卡'
        : existingCard.suspendedReason;
    const nextSuspendedAt =
      effectiveLifecycle === 'paused'
        ? existingCard.suspendedAt || nowIso
        : existingCard.suspendedAt;

    // Strictly preserve FSRS history, starred, and user pause status while upgrading legacy non-namespaced IDs cleanly
    updatedCardsArray[existingIdx] = {
      ...existingCard,
      id: normalizedCardId,
      subject: resolvedSubjects.primarySubject,
      chapter,
      front: extCard.front,
      back: extCard.back,
      mnemonic: existingCard.source === 'external-pack' ? '' : existingCard.mnemonic,
      linkNote,
      source: 'external-pack',
      verificationStatus: 'external-beta',
      suspended: nextSuspended,
      suspendedReason: nextSuspendedReason,
      suspendedAt: nextSuspendedAt,
      fsrs: nextFsrs,
      externalMeta: {
        ...baseExternalMeta,
        needsRelearn,
        previousBack,
        revisionUpdatedAt,
        revisionChangeNote,
      },
    };
  });

  // Apply standalone revocations (via revoked_card_ids / revoked_fact_ids / revocations) to existing cards not listed in pkg.cards
  const processedCardUpstreamIds = new Set(pkg.cards.map((c) => c.id));
  for (let i = 0; i < updatedCardsArray.length; i++) {
    const card = updatedCardsArray[i];
    if (card.source !== 'external-pack' || !card.externalMeta) continue;
    const upstreamId = getExternalUpstreamCardId(card);
    if (processedCardUpstreamIds.has(upstreamId)) continue;

    const cardSeries = derivePackageSeries(
      card.externalMeta.packageId,
      card.externalMeta.packageSeries
    );
    if (cardSeries && cardSeries !== incomingSeries) continue;

    const cardRev = revokedCardReasons.get(upstreamId) ?? revokedCardReasons.get(card.id);
    const factRev = revokedFactReasons.get(card.externalMeta.factId);
    const rev = cardRev ?? factRev;
    if (rev) {
      const alreadyRevoked = isCardRevoked(card);
      if (!alreadyRevoked) {
        revokedCards += 1;
      }
      updatedCardsArray[i] = {
        ...card,
        externalMeta: {
          ...card.externalMeta,
          lifecycleStatus: rev.status,
          revokedReason: rev.reason ?? card.externalMeta.revokedReason,
          revokedAt: rev.revokedAt ?? card.externalMeta.revokedAt ?? nowIso,
          supersededBy: rev.supersededBy ?? card.externalMeta.supersededBy,
        },
      };
    }
  }

  const nextCards = [...updatedCardsArray, ...newlyCreatedCards];
  const remappedSession: ActiveReviewSession | null | undefined =
    options.activeSession && legacyCardIdRemap.size > 0
      ? {
          ...options.activeSession,
          cardIds: options.activeSession.cardIds.map((id) => legacyCardIdRemap.get(id) ?? id),
          completedIds: options.activeSession.completedIds.map(
            (id) => legacyCardIdRemap.get(id) ?? id
          ),
          requeuedIds: (options.activeSession.requeuedIds ?? []).map(
            (id) => legacyCardIdRemap.get(id) ?? id
          ),
        }
      : options.activeSession;
  const nextActiveSession = stripUnavailableFromSession(remappedSession, nextCards);

  const computedCounts = computePackageCounts(pkg);
  const existingPkg = baseStore.packages.find((p) => p.package_id === pkg.package_id);
  const nextPkgMeta: ImportedExternalPackageMeta = {
    package_id: pkg.package_id,
    package_family: pkg.package_family ?? incomingSeries,
    package_series: incomingSeries,
    release_sequence: pkg.release_sequence,
    previous_package_sha256: pkg.previous_package_sha256 ?? undefined,
    snapshot_kind: pkg.snapshot_kind,
    revision_policy: pkg.revision_policy,
    schema_version: pkg.schema_version,
    date: pkg.date,
    language: pkg.language,
    target_exam: pkg.target_exam,
    purpose: pkg.purpose,
    notice: pkg.notice,
    production_release_status: pkg.production_release_status,
    source_queue_sha256: pkg.source_queue_sha256,
    package_sha256: pkg.package_sha256,
    verified_sha256: verifiedSha256,
    integrity_note: integrityNote,
    installedFrom: options.installedFrom ?? existingPkg?.installedFrom,
    counts: computedCounts,
    feedback_contract: pkg.feedback_contract ?? DEFAULT_FEEDBACK_CONTRACT,
    importedAt: existingPkg?.importedAt ?? nowIso,
    updatedAt: nowIso,
  };
  const nextPackages = [
    nextPkgMeta,
    ...baseStore.packages.filter((p) => p.package_id !== pkg.package_id),
  ];

  const isIdempotent =
    Boolean(existingPkg) &&
    addedCards === 0 &&
    updatedCards === 0 &&
    addedFacts === 0 &&
    updatedFacts === 0 &&
    revokedCards === 0 &&
    !futureCollectionsAddedOrUpdated;

  return {
    ok: true,
    nextCards,
    nextExternalKnowledge: {
      packages: nextPackages,
      sources: nextSources,
      facts: nextFacts,
      feedbacks: baseStore.feedbacks,
      ...(Object.keys(nextSyllabusNodes).length ? { syllabusNodes: nextSyllabusNodes } : {}),
      ...(Object.keys(nextQuestions).length ? { questions: nextQuestions } : {}),
      ...(Object.keys(nextCases).length ? { cases: nextCases } : {}),
    },
    nextActiveSession,
    summary: {
      packageId: pkg.package_id,
      packageSeries: incomingSeries,
      schemaVersion: pkg.schema_version,
      verifiedSha256,
      integrityNote,
      isUpdate: Boolean(existingPkg) || existingSameSeriesPackages.length > 0,
      idempotent: isIdempotent,
      addedCards,
      updatedCards,
      unchangedCards,
      relearnFlaggedCards,
      revokedCards,
      addedFacts,
      updatedFacts,
      unchangedFacts,
      totalSources: Object.keys(nextSources).length,
      distinctCandidateIds: computedCounts.distinct_candidate_ids,
    },
  };
}

export interface ExternalCandidatePointGroup {
  candidateId: string;
  section: string;
  chapter: string;
  topic: string;
  aspect: string;
  requirement: string;
  facts: ExternalKnowledgeFact[];
  cards: StudyFlashcard[];
  dueCount: number;
  suspendedCount: number;
  revokedCount: number;
  relearnCount: number;
}

export interface ExternalChapterGroup {
  chapter: string;
  topics: string[];
  candidates: ExternalCandidatePointGroup[];
  factCount: number;
  cardCount: number;
  dueCount: number;
  suspendedCount: number;
  revokedCount: number;
  relearnCount: number;
}

export interface ExternalSectionGroup {
  section: string;
  chapters: ExternalChapterGroup[];
  factCount: number;
  cardCount: number;
  dueCount: number;
  suspendedCount: number;
  revokedCount: number;
  relearnCount: number;
  candidateCount: number;
}

/**
 * Organizes imported external facts and linked cards into a 3-level hierarchy:
 * Discipline (学科) -> Chapter (章节) -> Candidate Exam Point (考点 candidate_id).
 */
export function buildExternalTaxonomy(
  factsRecord: Record<string, ExternalKnowledgeFact>,
  cards: StudyFlashcard[],
  now: Date = new Date()
): ExternalSectionGroup[] {
  const cardsByFactId = new Map<string, StudyFlashcard[]>();
  for (const card of cards) {
    const fId = card.externalMeta?.factId;
    if (!fId) continue;
    const list = cardsByFactId.get(fId) ?? [];
    list.push(card);
    cardsByFactId.set(fId, list);
  }

  const sectionMap = new Map<
    string,
    Map<string, Map<string, ExternalCandidatePointGroup>>
  >();

  for (const fact of Object.values(factsRecord)) {
    const section = getExternalSection(fact.candidate_path);
    const chapter = getExternalChapter(fact.candidate_path);
    const topic = getExternalTopic(fact.candidate_path);
    const aspect = getExternalAspect(fact.candidate_path);

    let chapterMap = sectionMap.get(section);
    if (!chapterMap) {
      chapterMap = new Map();
      sectionMap.set(section, chapterMap);
    }

    let candMap = chapterMap.get(chapter);
    if (!candMap) {
      candMap = new Map();
      chapterMap.set(chapter, candMap);
    }

    let candGroup = candMap.get(fact.candidate_id);
    if (!candGroup) {
      candGroup = {
        candidateId: fact.candidate_id,
        section,
        chapter,
        topic,
        aspect,
        requirement: fact.requirement,
        facts: [],
        cards: [],
        dueCount: 0,
        suspendedCount: 0,
        revokedCount: 0,
        relearnCount: 0,
      };
      candMap.set(fact.candidate_id, candGroup);
    }

    candGroup.facts.push(fact);
    const linked = cardsByFactId.get(fact.id) ?? [];
    for (const c of linked) {
      candGroup.cards.push(c);
      if (isCardRevoked(c)) {
        candGroup.revokedCount += 1;
      } else if (c.suspended) {
        candGroup.suspendedCount += 1;
      } else {
        if (c.externalMeta?.needsRelearn) {
          candGroup.relearnCount += 1;
        }
        if (isCardDue(c, now)) {
          candGroup.dueCount += 1;
        }
      }
    }
  }

  const sections: ExternalSectionGroup[] = [];
  for (const [section, chapterMap] of sectionMap.entries()) {
    const chapters: ExternalChapterGroup[] = [];
    let secFacts = 0;
    let secCards = 0;
    let secDue = 0;
    let secSuspended = 0;
    let secRevoked = 0;
    let secRelearn = 0;
    let secCandidates = 0;

    for (const [chapter, candMap] of chapterMap.entries()) {
      const candidates = Array.from(candMap.values());
      const topics = Array.from(new Set(candidates.map((c) => c.topic)));
      const factCount = candidates.reduce((sum, c) => sum + c.facts.length, 0);
      const cardCount = candidates.reduce((sum, c) => sum + c.cards.length, 0);
      const dueCount = candidates.reduce((sum, c) => sum + c.dueCount, 0);
      const suspendedCount = candidates.reduce((sum, c) => sum + c.suspendedCount, 0);
      const revokedCount = candidates.reduce((sum, c) => sum + c.revokedCount, 0);
      const relearnCount = candidates.reduce((sum, c) => sum + c.relearnCount, 0);

      chapters.push({
        chapter,
        topics,
        candidates,
        factCount,
        cardCount,
        dueCount,
        suspendedCount,
        revokedCount,
        relearnCount,
      });

      secFacts += factCount;
      secCards += cardCount;
      secDue += dueCount;
      secSuspended += suspendedCount;
      secRevoked += revokedCount;
      secRelearn += relearnCount;
      secCandidates += candidates.length;
    }

    sections.push({
      section,
      chapters,
      factCount: secFacts,
      cardCount: secCards,
      dueCount: secDue,
      suspendedCount: secSuspended,
      revokedCount: secRevoked,
      relearnCount: secRelearn,
      candidateCount: secCandidates,
    });
  }

  return sections.sort(
    (a, b) => b.factCount - a.factCount || a.section.localeCompare(b.section, 'zh-CN')
  );
}

export interface RelatedExternalItem {
  fact: ExternalKnowledgeFact;
  card?: StudyFlashcard;
}

export interface RelatedExternalKnowledge {
  sameCandidate: RelatedExternalItem[];
  sameTopic: RelatedExternalItem[];
}

export function getRelatedExternalKnowledge(
  factId: string,
  factsRecord: Record<string, ExternalKnowledgeFact>,
  cards: StudyFlashcard[]
): RelatedExternalKnowledge {
  const current = factsRecord[factId];
  if (!current) {
    return { sameCandidate: [], sameTopic: [] };
  }

  const cardByFactId = new Map<string, StudyFlashcard>();
  for (const card of cards) {
    if (card.externalMeta?.factId && !cardByFactId.has(card.externalMeta.factId)) {
      cardByFactId.set(card.externalMeta.factId, card);
    }
  }

  const currentTopic = getExternalTopic(current.candidate_path);
  const currentSection = getExternalSection(current.candidate_path);

  const sameCandidate: RelatedExternalItem[] = [];
  const sameTopic: RelatedExternalItem[] = [];

  for (const fact of Object.values(factsRecord)) {
    if (fact.id === factId) continue;
    const linked = cardByFactId.get(fact.id);
    if (!linked || !canAutoReview(linked) ||
        ['paused', 'revoked', 'superseded'].includes(fact.lifecycle_status ?? '')) continue;
    const item: RelatedExternalItem = {
      fact,
      card: cardByFactId.get(fact.id),
    };
    if (fact.candidate_id === current.candidate_id) {
      sameCandidate.push(item);
    } else if (
      getExternalSection(fact.candidate_path) === currentSection &&
      getExternalTopic(fact.candidate_path) === currentTopic
    ) {
      sameTopic.push(item);
    }
  }

  return { sameCandidate, sameTopic };
}

export interface CreateFeedbackInput {
  card: StudyFlashcard;
  fact?: ExternalKnowledgeFact;
  category: string;
  comment: string;
  pauseCard: boolean;
}

export type CreateFeedbackResult =
  | { ok: true; record: KnowledgeFeedbackRecord }
  | { ok: false; error: string };

export function createKnowledgeFeedbackRecord(
  input: CreateFeedbackInput,
  now: Date = new Date()
): CreateFeedbackResult {
  const trimmedComment = input.comment.trim();
  if (!trimmedComment) {
    return {
      ok: false,
      error: '请填写具体的问题描述或改进建议后再提交。',
    };
  }

  const privacyRisk = detectPatientPrivacyRisk(trimmedComment);
  if (privacyRisk.hasRisk) {
    return {
      ok: false,
      error:
        privacyRisk.reason ??
        '检测到疑似真实患者隐私信息，请删除脱敏后再提交反馈。',
    };
  }

  const meta = input.card.externalMeta;
  const record: KnowledgeFeedbackRecord = {
    id: `fb-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    // Always export the upstream external card_id (unprefixed) for ChatGPT ingestion
    card_id: getExternalUpstreamCardId(input.card),
    fact_id: meta?.factId ?? input.fact?.id,
    package_id: meta?.packageId ?? input.fact?.package_id,
    schema_version: meta?.schemaVersion ?? input.fact?.schema_version,
    revision: meta?.revision ?? input.fact?.revision ?? 1,
    origin_record_sha256: meta?.originRecordSha256 ?? input.fact?.origin_record_sha256 ?? '',
    category: input.category.trim() || '体验问题',
    comment: trimmedComment,
    card_paused: input.pauseCard,
    original_summary: {
      front: input.card.front,
      back: input.card.back,
      statement: input.fact?.statement,
      candidate_id: meta?.candidateId ?? input.fact?.candidate_id,
      candidate_path: meta?.candidatePath ?? input.fact?.candidate_path,
      subject: input.card.subject,
      chapter: input.card.chapter,
    },
    created_at: now.toISOString(),
  };

  return { ok: true, record };
}

export interface FeedbackExportPayload {
  export_schema: 'nurnote-feedback-export-v1';
  exported_at: string;
  privacy_notice: string;
  packages: Array<{
    package_id: string;
    schema_version: string;
    date: string;
    package_sha256?: string;
    production_release_status: string;
  }>;
  total_feedbacks: number;
  items: KnowledgeFeedbackRecord[];
}

export function buildFeedbackExportPayload(
  feedbacks: KnowledgeFeedbackRecord[],
  externalKnowledge: ExternalKnowledgeStore | undefined,
  now: Date = new Date()
): FeedbackExportPayload {
  const packages = (externalKnowledge?.packages ?? []).map((p) => ({
    package_id: p.package_id,
    schema_version: p.schema_version,
    date: p.date,
    package_sha256: p.package_sha256,
    production_release_status: p.production_release_status,
  }));

  const privacyNotice =
    externalKnowledge?.packages[0]?.feedback_contract?.privacy ??
    DEFAULT_FEEDBACK_CONTRACT.privacy;

  return {
    export_schema: 'nurnote-feedback-export-v1',
    exported_at: now.toISOString(),
    privacy_notice: privacyNotice,
    packages,
    total_feedbacks: feedbacks.length,
    items: feedbacks,
  };
}
