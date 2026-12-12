import { z } from 'zod';

const ExternalNursingSubjectSchema = z.enum([
  '基础知识',
  '相关专业知识',
  '专业知识',
  '专业实践能力',
]);

export const ExternalLifecycleStatusSchema = z.enum([
  'active',
  'paused',
  'revoked',
  'superseded',
]);

export const ExternalSubjectClassificationSourceSchema = z.enum(['explicit', 'inferred']);

const SafeOptionalHttpUrlSchema = z
  .string()
  .trim()
  .max(600)
  .refine((val) => val.startsWith('https://') || val.startsWith('http://'), {
    message: '来源链接必须使用 http:// 或 https:// 协议',
  })
  .optional();

export const ExternalKnowledgeSourceSchema = z.object({
  title: z.string().trim().min(1).max(300),
  attribution: z.string().trim().max(600).optional(),
  license: z.string().trim().max(120).optional(),
  url: SafeOptionalHttpUrlSchema,
  license_url: SafeOptionalHttpUrlSchema,
  adaptation: z.string().trim().max(800).optional(),
  status_checked_on: z.string().trim().max(40).optional(),
  status_url: SafeOptionalHttpUrlSchema,
  reuse_status: z.string().trim().max(240).optional(),
});

export const ExternalEvidenceRefSchema = z.object({
  source: z.string().trim().min(1).max(120),
  pages: z.array(z.number().int().min(0)).default([]),
  locator: z.string().trim().min(1).max(300),
  id: z.string().trim().min(1).max(160),
  body_sha256: z.string().trim().min(1).max(128),
});

export const ExternalRevocationEntrySchema = z.object({
  id: z.string().trim().min(1).max(180),
  target: z.enum(['fact', 'card']).optional(),
  reason: z.string().trim().max(400).optional(),
  superseded_by: z.string().trim().max(180).optional(),
  revoked_at: z.string().trim().max(80).optional(),
});

export const ExternalSyllabusEvidenceSchema = z
  .object({
    mapping_status: z.string().trim().max(160).optional(),
    page: z.number().int().min(0).optional(),
    row_id: z.string().trim().max(120).optional(),
    subject_anchor_row: z.string().trim().max(120).optional(),
  })
  .passthrough();

export const ExternalRevisionPolicySchema = z
  .object({
    canonical_sha256: z.string().trim().max(400).optional(),
    fact_revision: z.string().trim().max(400).optional(),
    missing_ids: z.string().trim().max(200).optional(),
    origin_record_sha256: z.string().trim().max(400).optional(),
  })
  .passthrough();

export const ExternalKnowledgeFactSchema = z.object({
  id: z.string().trim().min(1).max(180),
  revision: z.number().int().min(1),
  source_revision: z.number().int().min(1).optional(),
  candidate_id: z.string().trim().min(1).max(160),
  candidate_path: z.array(z.string().trim().min(1).max(160)).min(1).max(8),
  requirement: z.string().trim().min(1).max(40),
  statement: z.string().trim().min(1).max(2000),
  evidence_refs: z.array(ExternalEvidenceRefSchema).min(1),
  origin_record_sha256: z.string().trim().min(1).max(128),
  review_status: z.string().trim().min(1).max(160),
  exam_alignment: z.string().trim().min(1).max(160),
  distribution: z.string().trim().min(1).max(120),
  production_release_status: z.string().trim().min(1).max(80),
  subject: ExternalNursingSubjectSchema.optional(),
  subject_code: z.string().trim().max(24).optional(),
  exam_subjects: z.array(ExternalNursingSubjectSchema).min(1).max(4).optional(),
  exam_subject: ExternalNursingSubjectSchema.optional(),
  syllabus_evidence: ExternalSyllabusEvidenceSchema.optional(),
  status: ExternalLifecycleStatusSchema.optional(),
  lifecycle_status: ExternalLifecycleStatusSchema.optional(),
  revoked_reason: z.string().trim().max(400).optional(),
  superseded_by: z.string().trim().max(180).optional(),
  package_id: z.string().trim().max(160).optional(),
  package_series: z.string().trim().max(160).optional(),
  schema_version: z.string().trim().max(80).optional(),
});

export const ExternalKnowledgeCardInputSchema = z.object({
  id: z.string().trim().min(1).max(180),
  fact_id: z.string().trim().min(1).max(180),
  type: z.string().trim().min(1).max(40),
  front: z.string().trim().min(1).max(1000),
  back: z.string().trim().min(1).max(2000),
  revision: z.number().int().min(1),
  feedback_enabled: z.boolean().optional(),
  exam_subjects: z.array(ExternalNursingSubjectSchema).min(1).max(4).optional(),
  exam_subject: ExternalNursingSubjectSchema.optional(),
  status: ExternalLifecycleStatusSchema.optional(),
  lifecycle_status: ExternalLifecycleStatusSchema.optional(),
  revoked_reason: z.string().trim().max(400).optional(),
  superseded_by: z.string().trim().max(180).optional(),
});

export const ExternalFeedbackContractSchema = z.object({
  fields: z.array(z.string().trim().min(1).max(80)).min(1),
  categories: z.array(z.string().trim().min(1).max(80)).min(1),
  privacy: z.string().trim().min(1).max(400),
});

const SyllabusNode = z
  .object({
    id: z.string().trim().min(1).max(180).refine(id => !(id in Object.prototype)),
    parent_id: z.string().trim().min(1).max(180).nullable().optional(),
    level: z.string().trim().max(40).optional(),
    title: z.string().trim().min(1).max(300),
    code: z.string().trim().max(60).optional(),
    requirement: z.string().trim().max(40).optional(),
    exam_subjects: z.array(ExternalNursingSubjectSchema).max(4).optional(),
    order: z.number().int().min(0).optional(),
    revision: z.number().int().min(1).optional(),
  })
  .passthrough();

const QuizQuestion = z
  .object({
    id: z.string().trim().min(1).max(180).refine(id => !(id in Object.prototype)),
    fact_id: z.string().trim().max(180).optional(),
    candidate_id: z.string().trim().max(180).optional(),
    question_type: z.string().trim().max(40).optional(),
    stem: z.string().trim().min(1).max(2000),
    options: z.array(z.string().trim().min(1).max(600)).min(2).max(10),
    correct_index: z.number().int().min(0).max(9),
    correct_answer: z.string().trim().max(400).optional(),
    explanation: z.string().trim().max(3000).optional(),
    exam_subjects: z.array(ExternalNursingSubjectSchema).max(4).optional(),
    revision: z.number().int().min(1).optional(),
    review_status: z.string().trim().max(160).optional(),
    production_release_status: z.string().trim().max(80).optional(),
  })
  .passthrough()
  .superRefine((q, ctx) => {
    const index = q.correct_index;
    const answer = q.correct_answer;
    if (index >= q.options.length || (answer !== undefined &&
        answer !== q.options[index] && answer.toUpperCase() !== String.fromCharCode(65 + index))) {
      ctx.addIssue({ code: 'custom', message: '答案与选项不一致或索引越界' });
    }
  });

const ClinicalCase = z
  .object({
    id: z.string().trim().min(1).max(180).refine(id => !(id in Object.prototype)),
    candidate_id: z.string().trim().max(180).optional(),
    fact_ids: z.array(z.string().trim().min(1).max(180)).optional(),
    title: z.string().trim().min(1).max(300),
    department: z.string().trim().max(120).optional(),
    exam_subjects: z.array(ExternalNursingSubjectSchema).max(4).optional(),
    vignette: z.string().trim().min(1).max(4000),
    questions: z.array(QuizQuestion).min(1),
    revision: z.number().int().min(1).optional(),
    review_status: z.string().trim().max(160).optional(),
    production_release_status: z.string().trim().max(80).optional(),
  })
  .passthrough();

export const ExternalKnowledgePackageInputSchema = z
  .object({
    schema_version: z.string().trim().min(1).max(80),
    package_id: z.string().trim().min(1).max(160),
    package_family: z.string().trim().min(1).max(160).optional(),
    package_series: z.string().trim().min(1).max(160).optional(),
    release_sequence: z.number().int().min(0).optional(),
    previous_package_sha256: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{64}$/i, 'previous_package_sha256 必须为 64 位十六进制 SHA-256 摘要')
      .nullable()
      .optional(),
    snapshot_kind: z.string().trim().max(80).optional(),
    revision_policy: ExternalRevisionPolicySchema.optional(),
    date: z.string().trim().min(1).max(40),
    language: z.string().trim().min(1).max(30),
    target_exam: z.string().trim().max(160).optional(),
    purpose: z.string().trim().max(240).optional(),
    notice: z.string().trim().min(1).max(1000),
    production_release_status: z.string().trim().min(1).max(80),
    source_queue_sha256: z.string().trim().max(128).optional(),
    package_sha256: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{64}$/i, 'package_sha256 必须为 64 位十六进制 SHA-256 摘要'),
    counts: z
      .object({
        facts: z.number().int().min(0).optional(),
        cards: z.number().int().min(0).optional(),
        distinct_candidate_ids: z.number().int().min(0).optional(),
        syllabus_nodes: z.number().int().min(0).optional(),
        questions: z.number().int().min(0).optional(),
        cases: z.number().int().min(0).optional(),
        by_section: z.record(z.string(), z.number().int().min(0)).optional(),
        by_subject: z.record(z.string(), z.number().int().min(0)).optional(),
      })
      .passthrough()
      .optional(),
    sources: z.record(z.string().min(1), ExternalKnowledgeSourceSchema),
    facts: z.array(ExternalKnowledgeFactSchema),
    cards: z.array(ExternalKnowledgeCardInputSchema),
    syllabus_nodes: z.array(SyllabusNode).optional(),
    questions: z.array(QuizQuestion).optional(),
    cases: z.array(ClinicalCase).optional(),
    revoked_fact_ids: z.array(z.string().trim().min(1).max(180)).optional(),
    revoked_card_ids: z.array(z.string().trim().min(1).max(180)).optional(),
    revocations: z.array(ExternalRevocationEntrySchema).optional(),
    feedback_contract: ExternalFeedbackContractSchema.optional(),
  })
  .superRefine((pkg, ctx) => {
    const ids = new Set<string>();
    const nodes = new Map(pkg.syllabus_nodes?.map(n => [n.id, n.parent_id]));
    const candidates = new Map(pkg.facts.map(f => [f.id, f.candidate_id]));
    const candidateIds = new Set(candidates.values());
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    const questions = [...(pkg.questions ?? []), ...(pkg.cases ?? []).flatMap(c => c.questions)];
    for (const item of [...(pkg.syllabus_nodes ?? []), ...questions, ...(pkg.cases ?? [])]) {
      if (ids.has(item.id)) invalid('扩展资源 ID 重复 ' + item.id);
      ids.add(item.id);
      if (item.candidate_id !== undefined && !candidateIds.has(String(item.candidate_id))) {
        invalid('未知考点 ' + item.id);
      }
    }
    for (const q of questions) {
      if (q.fact_id !== undefined && (!candidates.has(q.fact_id) ||
          (q.candidate_id !== undefined && candidates.get(q.fact_id) !== q.candidate_id))) {
        invalid('题目知识引用无效 ' + q.id);
      }
    }
    for (const c of pkg.cases ?? []) {
      if (c.fact_ids?.some(id => !candidates.has(id))) invalid('病例知识引用无效 ' + c.id);
    }
    const done = new Set<string>();
    for (const start of nodes.keys()) {
      const chain = new Set<string>();
      let id: string | null | undefined = start;
      while (id && !done.has(id)) {
        if (!nodes.has(id) || chain.has(id)) {
          invalid('考纲节点不存在或层级循环 ' + id);
          break;
        }
        chain.add(id);
        id = nodes.get(id);
      }
      for (const key of chain) done.add(key);
    }
    const hasRevocations =
      (pkg.revoked_fact_ids?.length ?? 0) > 0 ||
      (pkg.revoked_card_ids?.length ?? 0) > 0 ||
      (pkg.revocations?.length ?? 0) > 0;
    const hasFutureContent =
      (pkg.syllabus_nodes?.length ?? 0) > 0 ||
      (pkg.questions?.length ?? 0) > 0 ||
      (pkg.cases?.length ?? 0) > 0;

    if (pkg.facts.length === 0 && pkg.cards.length === 0 && !hasRevocations && !hasFutureContent) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['cards'],
        message: '知识包不能为空：至少需要包含学习卡片、知识事实、题库/病例或撤回声明。',
      });
    }

    const sourceKeys = new Set(Object.keys(pkg.sources));
    const factIds = new Set<string>();

    for (let i = 0; i < pkg.facts.length; i++) {
      const fact = pkg.facts[i];
      if (factIds.has(fact.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['facts', i, 'id'],
          message: `存在重复的知识事实 ID：${fact.id}`,
        });
      }
      factIds.add(fact.id);

      for (let j = 0; j < fact.evidence_refs.length; j++) {
        const ref = fact.evidence_refs[j];
        if (!sourceKeys.has(ref.source)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['facts', i, 'evidence_refs', j, 'source'],
            message: `知识事实 ${fact.id} 引用了未定义的来源：${ref.source}`,
          });
        }
      }
    }

    const cardIds = new Set<string>();
    for (let i = 0; i < pkg.cards.length; i++) {
      const card = pkg.cards[i];
      if (cardIds.has(card.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['cards', i, 'id'],
          message: `存在重复的学习卡片 ID：${card.id}`,
        });
      }
      cardIds.add(card.id);

      if (!factIds.has(card.fact_id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['cards', i, 'fact_id'],
          message: `学习卡片 ${card.id} 引用了不存在的知识事实 ID：${card.fact_id}`,
        });
      }
    }
  });

export const ImportedExternalPackageMetaSchema = z.object({
  package_id: z.string().trim().min(1).max(160),
  package_family: z.string().trim().max(160).optional(),
  package_series: z.string().trim().max(160).optional(),
  release_sequence: z.number().int().min(0).optional(),
  previous_package_sha256: z.string().trim().max(128).optional(),
  snapshot_kind: z.string().trim().max(80).optional(),
  revision_policy: ExternalRevisionPolicySchema.optional(),
  schema_version: z.string().trim().min(1).max(80),
  date: z.string().trim().min(1).max(40),
  language: z.string().trim().min(1).max(30),
  target_exam: z.string().trim().max(160).optional(),
  purpose: z.string().trim().max(240).optional(),
  notice: z.string().trim().min(1).max(1000),
  production_release_status: z.string().trim().min(1).max(80),
  source_queue_sha256: z.string().trim().max(128).optional(),
  package_sha256: z.string().trim().max(128).optional(),
  verified_sha256: z.string().trim().max(128).optional(),
  integrity_note: z.string().trim().max(400).optional(),
  installedFrom: z.enum(['bundled', 'manual', 'controlled-url']).optional(),
  counts: z.object({
    facts: z.number().int().min(0),
    cards: z.number().int().min(0),
    distinct_candidate_ids: z.number().int().min(0),
    syllabus_nodes: z.number().int().min(0).optional(),
    questions: z.number().int().min(0).optional(),
    cases: z.number().int().min(0).optional(),
    by_section: z.record(z.string(), z.number().int().min(0)),
    by_subject: z.record(z.string(), z.number().int().min(0)).optional(),
  }),
  feedback_contract: ExternalFeedbackContractSchema,
  importedAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export const ExternalCardMetaSchema = z.object({
  externalCardId: z.string().trim().max(180).optional(),
  packageId: z.string().trim().min(1).max(160),
  packageSeries: z.string().trim().max(160).optional(),
  releaseSequence: z.number().int().min(0).optional(),
  schemaVersion: z.string().trim().min(1).max(80),
  factId: z.string().trim().min(1).max(180),
  cardType: z.string().trim().min(1).max(40),
  revision: z.number().int().min(1),
  factRevision: z.number().int().min(1),
  sourceRevision: z.number().int().min(1).optional(),
  originRecordSha256: z.string().trim().min(1).max(128),
  candidateId: z.string().trim().min(1).max(160),
  candidatePath: z.array(z.string().trim().min(1).max(160)).min(1).max(8),
  requirement: z.string().trim().min(1).max(40),
  reviewStatus: z.string().trim().min(1).max(160),
  examAlignment: z.string().trim().min(1).max(160),
  distribution: z.string().trim().min(1).max(120),
  productionReleaseStatus: z.string().trim().min(1).max(80),
  feedbackEnabled: z.boolean(),
  examSubjects: z.array(ExternalNursingSubjectSchema).min(1).max(4).optional(),
  cardExplicitSubjects: z.array(ExternalNursingSubjectSchema).max(4).optional(),
  subjectCode: z.string().trim().max(24).optional(),
  syllabusEvidence: ExternalSyllabusEvidenceSchema.optional(),
  subjectClassificationSource: ExternalSubjectClassificationSourceSchema.optional(),
  lifecycleStatus: ExternalLifecycleStatusSchema.optional(),
  revokedReason: z.string().trim().max(400).optional(),
  revokedAt: z.string().trim().max(80).optional(),
  supersededBy: z.string().trim().max(180).optional(),
  needsRelearn: z.boolean().optional(),
  previousBack: z.string().max(2000).optional(),
  revisionUpdatedAt: z.string().trim().max(80).optional(),
  revisionChangeNote: z.string().trim().max(400).optional(),
});

export const KnowledgeFeedbackRecordSchema = z.object({
  id: z.string().trim().min(1).max(160),
  card_id: z.string().trim().min(1).max(180),
  fact_id: z.string().trim().max(180).optional(),
  package_id: z.string().trim().max(160).optional(),
  schema_version: z.string().trim().max(80).optional(),
  revision: z.number().int().min(0),
  origin_record_sha256: z.string().trim().max(128),
  category: z.string().trim().min(1).max(80),
  comment: z.string().trim().min(1).max(2000),
  card_paused: z.boolean(),
  original_summary: z.object({
    front: z.string().max(1000),
    back: z.string().max(2000),
    statement: z.string().max(2000).optional(),
    candidate_id: z.string().max(160).optional(),
    candidate_path: z.array(z.string().max(160)).optional(),
    subject: ExternalNursingSubjectSchema,
    chapter: z.string().max(240),
  }),
  created_at: z.string().min(1),
});

export const ExternalKnowledgeStoreSchema = z.object({
  packages: z.array(ImportedExternalPackageMetaSchema),
  sources: z.record(z.string().min(1), ExternalKnowledgeSourceSchema),
  facts: z.record(z.string().min(1), ExternalKnowledgeFactSchema),
  feedbacks: z.array(KnowledgeFeedbackRecordSchema),
  syllabusNodes: z.record(z.string().min(1), SyllabusNode).optional(),
  questions: z.record(z.string().min(1), QuizQuestion).optional(),
  cases: z.record(z.string().min(1), ClinicalCase).optional(),
});
