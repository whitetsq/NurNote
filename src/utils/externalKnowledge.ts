import { detectPatientPrivacyRisk } from '../schemas/aiSchemas';
import { ExternalKnowledgePackageInputSchema } from '../schemas/externalKnowledgeSchema';
import type {
  ExternalCardMeta,
  ExternalFeedbackContract,
  ExternalKnowledgeFact,
  ExternalKnowledgePackageInput,
  ExternalKnowledgeSource,
  ExternalKnowledgeStore,
  ImportedExternalPackageMeta,
  KnowledgeFeedbackRecord,
  NursingSubject,
  StudyFlashcard,
} from '../types/study';
import { createStudyFlashcard, isCardDue } from './fsrsEngine';

export const DEFAULT_EXTERNAL_BETA_PACK_URL =
  '/assets/aistudio/nurnote-knowledge-beta-0.1_07b973e6.json';

export const DEFAULT_FEEDBACK_CONTRACT: ExternalFeedbackContract = {
  fields: ['card_id', 'revision', 'origin_record_sha256', 'category', 'comment'],
  categories: ['疑似知识错误', '证据不足', '考纲不符', '表述不清', '重复', '体验问题'],
  privacy: '不要输入真实患者资料；学习反馈不视为医学审核通过。',
};

export function createEmptyExternalKnowledgeStore(): ExternalKnowledgeStore {
  return {
    packages: [],
    sources: {},
    facts: {},
    feedbacks: [],
  };
}

export type ParseExternalPackageResult =
  | { ok: true; data: ExternalKnowledgePackageInput }
  | { ok: false; error: string };

export function parseExternalKnowledgePackage(rawJsonText: string): ParseExternalPackageResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return {
      ok: false,
      error: '文件不是有效的 JSON 格式，请检查是否选择了正确的外部知识库数据包。',
    };
  }

  const validated = ExternalKnowledgePackageInputSchema.safeParse(parsed);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0];
    const pathLabel = firstIssue?.path?.length ? `（${firstIssue.path.join('.')}）` : '';
    return {
      ok: false,
      error: firstIssue
        ? `外部知识库结构校验未通过${pathLabel}：${firstIssue.message}`
        : '外部知识库数据包结构校验未通过，未导入。',
    };
  }

  return { ok: true, data: validated.data };
}

/**
 * Deterministically maps an external knowledge fact's candidate_path to NurNote's
 * 4-subject exam framework so existing FSRS mastery statistics and subject filters work seamlessly.
 */
export function mapExternalFactToSubject(fact: ExternalKnowledgeFact): NursingSubject {
  const aspect = fact.candidate_path[fact.candidate_path.length - 1] ?? '';
  const joined = fact.candidate_path.join(' ');

  if (/(?:护理措施|护理评估|手卫生|手的消毒|操作|隔离|术前护理|术后护理|健康教育|卧位|饮食护理)/.test(aspect) || /(?:手卫生|手的消毒|基础护理学)/.test(joined)) {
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
  if (status.includes('pending')) {
    return '待审核';
  }
  if (status.includes('verified') || status.includes('approved')) {
    return '已审核';
  }
  return status;
}

export function formatExamAlignmentLabel(alignment: string): string {
  if (alignment === 'candidate_not_confirmed') {
    return '候选考点待确认';
  }
  if (alignment.includes('confirmed')) {
    return '考点已确认';
  }
  return alignment;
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

export function isProductionReleaseBlocked(status?: string): boolean {
  return !status || status === 'blocked';
}

function computePackageCounts(pkg: ExternalKnowledgePackageInput): ImportedExternalPackageMeta['counts'] {
  const distinctCandidates = new Set<string>();
  const bySection: Record<string, number> = {};
  for (const fact of pkg.facts) {
    distinctCandidates.add(fact.candidate_id);
    const sec = getExternalSection(fact.candidate_path);
    bySection[sec] = (bySection[sec] ?? 0) + 1;
  }
  return {
    facts: pkg.facts.length,
    cards: pkg.cards.length,
    distinct_candidate_ids: distinctCandidates.size,
    by_section: bySection,
  };
}

function hasCardContentChanged(
  existing: StudyFlashcard,
  nextFront: string,
  nextBack: string,
  nextSubject: NursingSubject,
  nextChapter: string,
  nextLinkNote: string,
  nextMeta: ExternalCardMeta
): boolean {
  const prevMeta = existing.externalMeta;
  if (!prevMeta) return true;
  return (
    existing.front !== nextFront ||
    existing.back !== nextBack ||
    existing.subject !== nextSubject ||
    existing.chapter !== nextChapter ||
    existing.linkNote !== nextLinkNote ||
    prevMeta.packageId !== nextMeta.packageId ||
    prevMeta.schemaVersion !== nextMeta.schemaVersion ||
    prevMeta.revision !== nextMeta.revision ||
    prevMeta.factRevision !== nextMeta.factRevision ||
    prevMeta.originRecordSha256 !== nextMeta.originRecordSha256 ||
    prevMeta.candidateId !== nextMeta.candidateId ||
    prevMeta.requirement !== nextMeta.requirement ||
    prevMeta.reviewStatus !== nextMeta.reviewStatus ||
    prevMeta.examAlignment !== nextMeta.examAlignment ||
    prevMeta.productionReleaseStatus !== nextMeta.productionReleaseStatus ||
    prevMeta.candidatePath.join('|') !== nextMeta.candidatePath.join('|')
  );
}

function hasFactChanged(
  existing: ExternalKnowledgeFact | undefined,
  incoming: ExternalKnowledgeFact
): boolean {
  if (!existing) return true;
  return (
    existing.revision !== incoming.revision ||
    existing.origin_record_sha256 !== incoming.origin_record_sha256 ||
    existing.statement !== incoming.statement ||
    existing.candidate_id !== incoming.candidate_id ||
    existing.requirement !== incoming.requirement ||
    existing.review_status !== incoming.review_status ||
    existing.exam_alignment !== incoming.exam_alignment ||
    existing.production_release_status !== incoming.production_release_status ||
    existing.candidate_path.join('|') !== incoming.candidate_path.join('|') ||
    existing.evidence_refs.length !== incoming.evidence_refs.length
  );
}

export interface ExternalPackageMergeSummary {
  packageId: string;
  schemaVersion: string;
  isUpdate: boolean;
  addedCards: number;
  updatedCards: number;
  unchangedCards: number;
  addedFacts: number;
  updatedFacts: number;
  totalSources: number;
  distinctCandidateIds: number;
}

export interface ExternalPackageMergeResult {
  nextCards: StudyFlashcard[];
  nextExternalKnowledge: ExternalKnowledgeStore;
  summary: ExternalPackageMergeSummary;
}

/**
 * Incrementally imports or updates an external JSON knowledge package.
 * - Preserves stable card IDs, fact IDs, package version metadata, and source provenance.
 * - Strictly preserves user FSRS scheduling state, stars, and suspended/pause status on updates.
 * - Never modifies or deletes unrelated built-in or user-created cards/entries.
 */
export function mergeExternalKnowledgePackage(
  currentCards: StudyFlashcard[],
  currentStore: ExternalKnowledgeStore | undefined,
  pkg: ExternalKnowledgePackageInput,
  now: Date = new Date()
): ExternalPackageMergeResult {
  const nowIso = now.toISOString();
  const baseStore: ExternalKnowledgeStore = currentStore ?? createEmptyExternalKnowledgeStore();

  // 1. Merge sources
  const nextSources: Record<string, ExternalKnowledgeSource> = {
    ...baseStore.sources,
    ...pkg.sources,
  };

  // 2. Upsert facts keyed by stable fact.id
  const nextFacts: Record<string, ExternalKnowledgeFact> = { ...baseStore.facts };
  let addedFacts = 0;
  let updatedFacts = 0;

  const incomingFactMap = new Map<string, ExternalKnowledgeFact>();
  for (const rawFact of pkg.facts) {
    const taggedFact: ExternalKnowledgeFact = {
      ...rawFact,
      package_id: pkg.package_id,
      schema_version: pkg.schema_version,
    };
    incomingFactMap.set(taggedFact.id, taggedFact);
    const existingFact = nextFacts[taggedFact.id];
    if (!existingFact) {
      addedFacts += 1;
    } else if (hasFactChanged(existingFact, taggedFact)) {
      updatedFacts += 1;
    }
    nextFacts[taggedFact.id] = taggedFact;
  }

  // 3. Upsert package metadata
  const computedCounts = computePackageCounts(pkg);
  const existingPkg = baseStore.packages.find((p) => p.package_id === pkg.package_id);
  const nextPkgMeta: ImportedExternalPackageMeta = {
    package_id: pkg.package_id,
    schema_version: pkg.schema_version,
    date: pkg.date,
    language: pkg.language,
    target_exam: pkg.target_exam,
    purpose: pkg.purpose,
    notice: pkg.notice,
    production_release_status: pkg.production_release_status,
    source_queue_sha256: pkg.source_queue_sha256,
    package_sha256: pkg.package_sha256,
    counts: computedCounts,
    feedback_contract: pkg.feedback_contract ?? DEFAULT_FEEDBACK_CONTRACT,
    importedAt: existingPkg?.importedAt ?? nowIso,
    updatedAt: nowIso,
  };
  const nextPackages = [
    nextPkgMeta,
    ...baseStore.packages.filter((p) => p.package_id !== pkg.package_id),
  ];

  // 4. Incrementally merge cards while preserving FSRS history, stars, and suspended status
  const existingCardIndexById = new Map<string, number>();
  currentCards.forEach((c, idx) => existingCardIndexById.set(c.id, idx));

  const updatedCardsArray = [...currentCards];
  const newlyCreatedCards: StudyFlashcard[] = [];

  let addedCards = 0;
  let updatedCards = 0;
  let unchangedCards = 0;

  pkg.cards.forEach((extCard, idx) => {
    const fact = incomingFactMap.get(extCard.fact_id) ?? nextFacts[extCard.fact_id];
    if (!fact) return;

    const subject = mapExternalFactToSubject(fact);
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

    const externalMeta: ExternalCardMeta = {
      packageId: pkg.package_id,
      schemaVersion: pkg.schema_version,
      factId: fact.id,
      cardType: extCard.type,
      revision: extCard.revision,
      factRevision: fact.revision,
      originRecordSha256: fact.origin_record_sha256,
      candidateId: fact.candidate_id,
      candidatePath: [...fact.candidate_path],
      requirement: fact.requirement,
      reviewStatus: fact.review_status,
      examAlignment: fact.exam_alignment,
      distribution: fact.distribution,
      productionReleaseStatus: fact.production_release_status,
      feedbackEnabled: extCard.feedback_enabled !== false,
    };

    const existingIdx = existingCardIndexById.get(extCard.id);
    if (existingIdx !== undefined) {
      const existingCard = updatedCardsArray[existingIdx];
      const changed = hasCardContentChanged(
        existingCard,
        extCard.front,
        extCard.back,
        subject,
        chapter,
        linkNote,
        externalMeta
      );
      if (changed) {
        updatedCards += 1;
      } else {
        unchangedCards += 1;
      }

      // Strictly preserve existing fsrs, starred, createdAt, suspended, suspendedReason, suspendedAt
      updatedCardsArray[existingIdx] = {
        ...existingCard,
        subject,
        chapter,
        front: extCard.front,
        back: extCard.back,
        mnemonic: existingCard.source === 'external-pack' ? '' : existingCard.mnemonic,
        linkNote,
        source: 'external-pack',
        verificationStatus: 'external-beta',
        externalMeta,
      };
    } else {
      addedCards += 1;
      const created = createStudyFlashcard(
        {
          id: extCard.id,
          subject,
          chapter,
          cardKind: extCard.type === 'cloze' ? 'cloze' : 'concept',
          front: extCard.front,
          back: extCard.back,
          // Never fabricate medical mnemonics for external knowledge facts
          mnemonic: '',
          linkNote,
          source: 'external-pack',
          verificationStatus: 'external-beta',
          externalMeta,
        },
        new Date(now.getTime() - (pkg.cards.length - idx))
      );
      newlyCreatedCards.push(created);
    }
  });

  const nextCards = [...updatedCardsArray, ...newlyCreatedCards];

  return {
    nextCards,
    nextExternalKnowledge: {
      packages: nextPackages,
      sources: nextSources,
      facts: nextFacts,
      feedbacks: baseStore.feedbacks,
    },
    summary: {
      packageId: pkg.package_id,
      schemaVersion: pkg.schema_version,
      isUpdate: Boolean(existingPkg),
      addedCards,
      updatedCards,
      unchangedCards,
      addedFacts,
      updatedFacts,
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
}

export interface ExternalChapterGroup {
  chapter: string;
  topics: string[];
  candidates: ExternalCandidatePointGroup[];
  factCount: number;
  cardCount: number;
  dueCount: number;
  suspendedCount: number;
}

export interface ExternalSectionGroup {
  section: string;
  chapters: ExternalChapterGroup[];
  factCount: number;
  cardCount: number;
  dueCount: number;
  suspendedCount: number;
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
      };
      candMap.set(fact.candidate_id, candGroup);
    }

    candGroup.facts.push(fact);
    const linked = cardsByFactId.get(fact.id) ?? [];
    for (const c of linked) {
      candGroup.cards.push(c);
      if (c.suspended) {
        candGroup.suspendedCount += 1;
      } else if (isCardDue(c, now)) {
        candGroup.dueCount += 1;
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
    let secCandidates = 0;

    for (const [chapter, candMap] of chapterMap.entries()) {
      const candidates = Array.from(candMap.values());
      const topics = Array.from(new Set(candidates.map((c) => c.topic)));
      const factCount = candidates.reduce((sum, c) => sum + c.facts.length, 0);
      const cardCount = candidates.reduce((sum, c) => sum + c.cards.length, 0);
      const dueCount = candidates.reduce((sum, c) => sum + c.dueCount, 0);
      const suspendedCount = candidates.reduce((sum, c) => sum + c.suspendedCount, 0);

      chapters.push({
        chapter,
        topics,
        candidates,
        factCount,
        cardCount,
        dueCount,
        suspendedCount,
      });

      secFacts += factCount;
      secCards += cardCount;
      secDue += dueCount;
      secSuspended += suspendedCount;
      secCandidates += candidates.length;
    }

    sections.push({
      section,
      chapters,
      factCount: secFacts,
      cardCount: secCards,
      dueCount: secDue,
      suspendedCount: secSuspended,
      candidateCount: secCandidates,
    });
  }

  return sections.sort((a, b) => b.factCount - a.factCount || a.section.localeCompare(b.section, 'zh-CN'));
}

export interface RelatedExternalItem {
  fact: ExternalKnowledgeFact;
  card?: StudyFlashcard;
}

export interface RelatedExternalKnowledge {
  sameCandidate: RelatedExternalItem[];
  sameTopic: RelatedExternalItem[];
}

/**
 * Finds related knowledge facts/cards for a given external fact:
 * 1) Same candidate_id exam point
 * 2) Same topic/chapter (excluding same candidate_id to avoid duplicates)
 */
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
    card_id: input.card.id,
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
