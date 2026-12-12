import { z } from 'zod';
import {
  ExternalCardMetaSchema,
  ExternalKnowledgeStoreSchema,
} from './externalKnowledgeSchema.ts';

export const NursingSubjectSchema = z.enum([
  '基础知识',
  '相关专业知识',
  '专业知识',
  '专业实践能力',
]);

// === 1. Snap-to-Solve (/api/ai/analyze-mistake) ===
export const AnalyzeMistakeRequestSchema = z
  .object({
    text: z.string().max(8000).optional(),
    imageBase64: z.string().max(12_000_000).optional(),
    imageMimeType: z
      .enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
      .optional(),
    privacyConfirmed: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.text?.trim() && !data.imageBase64?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: '请先拍一张题目照片，或直接粘贴题干文字。',
      });
    }
    if (data.imageBase64?.trim() && data.privacyConfirmed !== true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['privacyConfirmed'],
        message: '上传题目图片前必须先勾选确认不含真实患者隐私信息。',
      });
    }
  });

export const AnalyzeMistakeResponseSchema = z.object({
  title: z.string().trim().min(2).max(80),
  subject: NursingSubjectSchema.catch('专业知识'),
  chapter: z.string().trim().min(1).max(60),
  questionExtract: z.string().trim().min(4).max(1200),
  correctAnswer: z.string().trim().min(2).max(600),
  trapAnalysis: z.string().trim().min(2).max(1000),
  fourSubjectLink: z.object({
    basic: z.string().trim().min(2).max(500),
    related: z.string().trim().min(2).max(500),
    professional: z.string().trim().min(2).max(500),
    practice: z.string().trim().min(2).max(500),
  }),
  mnemonic: z.string().trim().min(2).max(300),
  flashcardFront: z.string().trim().min(2).max(400),
  flashcardBack: z.string().trim().min(2).max(800),
});

// === 2. Generate Flashcards (/api/ai/generate-cards) ===
export const GenerateCardsRequestSchema = z
  .object({
    notes: z.string().max(12000).optional(),
    fileBase64: z.string().max(14_000_000).optional(),
    fileMimeType: z.string().max(120).optional(),
    fileName: z.string().max(200).optional(),
    subjectHint: NursingSubjectSchema.optional(),
    count: z.coerce.number().int().min(2).max(8).default(5),
    privacyConfirmed: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.notes?.trim() && !data.fileBase64?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: '请先上传讲义文件，或粘贴网课笔记内容。',
      });
    }
    if (data.fileBase64?.trim() && data.privacyConfirmed !== true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['privacyConfirmed'],
        message: '上传讲义图片或 PDF 前必须先勾选确认不含真实患者隐私信息。',
      });
    }
  });

export const GeneratedCardItemSchema = z.object({
  subject: NursingSubjectSchema.catch('专业知识'),
  chapter: z.string().trim().min(1).max(60),
  front: z.string().trim().min(4).max(400),
  back: z.string().trim().min(2).max(800),
  mnemonic: z.string().trim().min(2).max(300),
  linkNote: z.string().trim().min(2).max(400),
});

export const GenerateCardsResponseSchema = z.object({
  cards: z.array(GeneratedCardItemSchema).min(1).max(10),
});

// === 3. Socratic Case Tutor (/api/ai/case-tutor) ===
export const CaseTutorRequestSchema = z.object({
  caseVignette: z.string().trim().min(5).max(3000),
  questionStem: z.string().max(800).optional(),
  options: z.array(z.string().max(400)).max(6).optional(),
  correctOption: z.string().max(400).optional(),
  selectedOption: z.string().max(400).optional(),
  userMessage: z.string().trim().min(1).max(1000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(1200),
      })
    )
    .max(12)
    .optional(),
});

// === 4. Generate Clinical Case (/api/ai/generate-case) ===
export const GenerateCaseRequestSchema = z.object({
  topic: z.string().trim().min(2, '请输入想专项练习的疾病主题').max(80),
});

export const CaseQuestionSchema = z
  .object({
    id: z.string().optional(),
    stem: z.string().trim().min(4).max(500),
    options: z.array(z.string().trim().min(1).max(300)).min(2).max(6),
    correctIndex: z.number().int().min(0),
    socraticHint: z.string().trim().min(2).max(400),
    explanation: z.string().trim().min(4).max(800),
    mnemonic: z.string().trim().min(2).max(300),
  })
  .refine((q) => q.correctIndex < q.options.length, {
    message: 'AI 返回的正确答案索引超出选项范围',
  });

export const GenerateCaseResponseSchema = z.object({
  title: z.string().trim().min(2).max(80),
  department: z.string().trim().min(2).max(40),
  subject: NursingSubjectSchema.catch('专业知识'),
  vignette: z.string().trim().min(15).max(1500),
  vitals: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(40),
        value: z.string().trim().min(1).max(60),
        abnormal: z.boolean(),
      })
    )
    .min(1)
    .max(6),
  keyClues: z.array(z.string().trim().min(1).max(120)).min(1).max(8),
  questions: z.array(CaseQuestionSchema).min(1).max(5),
});

// === 5. Generate Podcast Script (/api/ai/generate-podcast-script) ===
export const GeneratePodcastRequestSchema = z
  .object({
    topic: z.string().max(300).optional(),
    notes: z.string().max(4000).optional(),
  })
  .refine((data) => Boolean((data.notes || data.topic || '').trim()), {
    message: '请输入考点主题或粘贴讲义片段。',
  });

export const GeneratePodcastResponseSchema = z.object({
  title: z.string().trim().min(2).max(80),
  subject: NursingSubjectSchema.catch('专业知识'),
  durationLabel: z.string().trim().min(2).max(30),
  summary: z.string().trim().min(4).max(300),
  keyTakeaways: z.array(z.string().trim().min(2).max(200)).min(1).max(6),
  lines: z
    .array(
      z.object({
        speaker: z.string().trim().min(1).max(30),
        text: z.string().trim().min(2).max(600),
      })
    )
    .min(2)
    .max(20),
});

// === 6. Draft Knowledge Entry from Course Notes (/api/ai/draft-knowledge) ===
export const ComparisonRowSchema = z.object({
  aspect: z.string().trim().min(1).max(60),
  a: z.string().trim().min(1).max(260),
  b: z.string().trim().min(1).max(260),
});

export const KnowledgeComparisonSchema = z
  .object({
    versus: z.string().trim().min(2).max(100).optional(),
    distinction: z.string().trim().min(2).max(320).optional(),
    titleA: z.string().trim().min(1).max(60).optional(),
    titleB: z.string().trim().min(1).max(60).optional(),
    rows: z.array(ComparisonRowSchema).max(8).optional(),
  })
  .refine(
    (c) =>
      Boolean(
        (c.titleA && c.titleB && c.rows && c.rows.length > 0) ||
          (c.versus && c.distinction)
      ),
    {
      message: '对比项必须包含完整的结构化对比行或鉴别说明。',
    }
  );

export const DraftKnowledgeEntryRequestSchema = z.object({
  topicOrNote: z.string().trim().min(2, '请输入想整理的知识点或听课笔记').max(4000),
  subjectHint: NursingSubjectSchema.optional(),
  chapterHint: z.string().trim().max(80).optional(),
});

export const DraftKnowledgeEntryResponseSchema = z.object({
  title: z.string().trim().min(2).max(80),
  aliases: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  subject: NursingSubjectSchema.catch('基础知识'),
  chapter: z.string().trim().min(1).max(60),
  summary: z.string().trim().min(4).max(360),
  keyPoints: z.array(z.string().trim().min(2).max(300)).min(1).max(6),
  mnemonic: z.string().trim().min(2).max(260),
  clinicalUpdate: z.string().trim().max(420).optional(),
  comparisons: z.array(KnowledgeComparisonSchema).max(4).default([]),
  suggestedCloze: z.string().trim().max(360).optional(),
});

const CLINICAL_PATIENT_LABEL_TERMS = new Set([
  '男',
  '女',
  '男性',
  '女性',
  '老年',
  '中年',
  '青年',
  '儿童',
  '小儿',
  '新生儿',
  '婴儿',
  '幼儿',
  '孕妇',
  '产妇',
  '患儿',
  '老人',
  '成年',
  '成人',
  '老年男性',
  '老年女性',
  '中年男性',
  '中年女性',
  '青年男性',
  '青年女性',
  '年轻女性',
  '年轻男性',
  '突发',
  '持续',
  '主诉',
  '意识',
  '神志',
  '呼吸',
  '心率',
  '血压',
  '体温',
  '脉搏',
  '咳嗽',
  '发热',
  '胸痛',
  '腹痛',
  '头痛',
  '呕吐',
  '腹泻',
  '昏迷',
  '抽搐',
  '休克',
  '水肿',
  '发绀',
  '乏力',
  '出汗',
  '查体',
  '入院',
  '出院',
  '既往',
  '否认',
  '术后',
  '术前',
  '产后',
  '产前',
  '清醒',
  '嗜睡',
  '烦躁',
  '焦虑',
  '卧床',
]);

const CLINICAL_DESCRIPTOR_HINT_RE =
  /(?:男|女|岁|年|月|天|小时|分钟|疼痛|痛|困难|不足|衰竭|休克|出血|感染|中毒|增高|降低|异常|阳性|阴性|正常|稳定|好转|加重|明显|剧烈|反复|间歇|阵发|慢性|急性|重度|中度|轻度|高热|低热|心慌|气短|胸闷|恶心|头晕|晕厥|麻木|苍白|黄疸|紫绀|少尿|无尿|多尿|血尿|水肿|发热|咳嗽|昏迷|抽搐|术后|产后|孕妇|患儿|老人)/;

/**
 * Lightweight privacy guard to prevent accidental submission of real patient identifiers (PHI/PII)
 * to external LLM providers.
 */
export function detectPatientPrivacyRisk(text: string): { hasRisk: boolean; reason?: string } {
  const trimmed = text.trim();
  if (!trimmed) return { hasRisk: false };

  // 18-digit Chinese national ID number
  if (/(?:^|[^\d])\d{6}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?:[^\d]|$)/.test(trimmed)) {
    return {
      hasRisk: true,
      reason: '检测到疑似身份证号，请先脱敏删除患者隐私信息后再提交。',
    };
  }

  // 11-digit mainland mobile number (continuous or formatted with spaces/hyphens, e.g. 138-1234-5678)
  if (/(?:^|[^\d])1[3-9]\d(?:[\s-]?\d{4}){2}(?:[^\d]|$)/.test(trimmed)) {
    return {
      hasRisk: true,
      reason: '检测到疑似手机号，请先删除真实联系方式后再提交。',
    };
  }

  // Explicit hospitalization / medical record / bed numbers with identifiers
  if (/(?:住院号|病历号|门诊号|就诊卡号|医保卡号)\s*[:：#]?\s*[A-Za-z0-9-]{4,}/.test(trimmed)) {
    return {
      hasRisk: true,
      reason: '检测到疑似住院号/病历号，请勿上传真实患者病历标识信息。',
    };
  }

  if (/(?:床号|病床号)\s*[:：#]?\s*[A-Za-z0-9-]{1,6}/.test(trimmed)) {
    return {
      hasRisk: true,
      reason: '检测到疑似真实床号信息，请删除患者床号等病区标识后再提交。',
    };
  }

  // Explicit patient real name field (e.g. "患者姓名：张三", "姓名:李四", "就诊人：王五")
  if (/(?:患者姓名|病人姓名|就诊人|姓名)\s*[:：]\s*[\u4e00-\u9fa5]{2,4}(?:[\s,，。；;（(]|$)/.test(trimmed)) {
    return {
      hasRisk: true,
      reason: '检测到疑似真实患者姓名字段，请删除姓名等隐私信息后再提交。',
    };
  }

  // Common clinical label with a person's name (e.g. "患者：张伟", "病人：李四"),
  // while allowing standard exam stems like "患者：女性，65岁" or "患者：突发胸痛"
  const patientLabelMatches = trimmed.matchAll(
    /(?:患者|病人)\s*[:：]\s*([\u4e00-\u9fa5]{2,4})(?:[\s,，。；;（(]|$)/g
  );
  for (const match of patientLabelMatches) {
    const candidate = match[1];
    if (
      candidate &&
      !CLINICAL_PATIENT_LABEL_TERMS.has(candidate) &&
      !CLINICAL_DESCRIPTOR_HINT_RE.test(candidate)
    ) {
      return {
        hasRisk: true,
        reason: '检测到疑似真实患者姓名，请先脱敏改为“某患者”后再提交。',
      };
    }
  }

  return { hasRisk: false };
}

/**
 * Checks multiple string fields for patient privacy risk and returns the first risk found.
 */
export function detectPatientPrivacyRiskInValues(
  values: Array<string | null | undefined>
): { hasRisk: boolean; reason?: string } {
  for (const value of values) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const risk = detectPatientPrivacyRisk(value);
    if (risk.hasRisk) {
      return risk;
    }
  }
  return { hasRisk: false };
}

// === 7. Study Data Backup / Restore & LocalStorage Validation ===
const SerializedFsrsSchema = z.object({
  due: z.string().min(1),
  stability: z.number(),
  difficulty: z.number(),
  scheduled_days: z.number(),
  learning_steps: z.number(),
  reps: z.number().int().min(0),
  lapses: z.number().int().min(0),
  state: z.number().int().min(0).max(3),
  last_review: z.string().optional(),
});

export const ContentVerificationStatusSchema = z.enum([
  'builtin',
  'ai-unverified',
  'user-verified',
  'external-beta',
]);

export const MedicalSourceSchema = z.object({
  title: z.string().trim().min(1).max(200),
  organization: z.string().trim().min(1).max(120),
  version: z.string().trim().min(1).max(80),
  publishedAt: z.string().trim().max(40).optional(),
  url: z
    .string()
    .trim()
    .max(400)
    .refine((val) => val.startsWith('https://'), {
      message: '参考链接必须使用 https:// 协议',
    })
    .optional(),
  doi: z.string().trim().max(120).optional(),
  recommendation: z.string().trim().max(300).optional(),
});

export const KnowledgeEntrySchema = z.object({
  id: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(160),
  aliases: z.array(z.string().max(60)),
  subject: NursingSubjectSchema,
  chapter: z.string().max(120),
  summary: z.string().min(1).max(1000),
  keyPoints: z.array(z.string().min(1).max(600)).min(1),
  mnemonic: z.string().max(600),
  clinicalUpdate: z.string().max(1000).optional(),
  suggestedCloze: z.string().max(600).optional(),
  comparisons: z.array(KnowledgeComparisonSchema),
  sourceRefs: z.array(z.string().max(240)),
  medicalSources: z.array(MedicalSourceSchema).optional(),
  originNote: z.string().max(200).optional(),
  reviewedAt: z.string().max(40).optional(),
  verificationStatus: ContentVerificationStatusSchema,
  relatedEntryIds: z.array(z.string().min(1)),
  starred: z.boolean().optional(),
  createdAt: z.string(),
});

export const ActiveReviewSessionSchema = z.object({
  durationMin: z.union([z.literal(1), z.literal(3), z.literal(5)]),
  cardIds: z.array(z.string().min(1)),
  completedIds: z.array(z.string().min(1)),
  requeuedIds: z.array(z.string().min(1)).optional(),
  startedAt: z.string(),
});

export const StudyProfileSchema = z.object({
  examTrack: z.enum(['junior', 'nurse', 'supervisor']),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')),
  shiftMode: z.enum(['off', 'day', 'night']),
  streakDays: z.number().int().min(0),
  lastActiveDate: z.string(),
  darkMode: z.boolean(),
  currentCourseSubject: NursingSubjectSchema.optional(),
  currentCourseChapter: z.string().optional(),
  lastStudiedEntryId: z.string().optional(),
  lastStudiedAt: z.string().optional(),
});

export const StudyFlashcardSchema = z.object({
  id: z.string().min(1),
  subject: NursingSubjectSchema,
  chapter: z.string(),
  cardKind: z.enum(['concept', 'cloze', 'comparison']).optional(),
  knowledgeEntryId: z.string().optional(),
  front: z.string().min(1),
  back: z.string().min(1),
  clozeText: z.string().optional(),
  comparisonPair: z
    .object({
      titleA: z.string(),
      titleB: z.string(),
      rows: z.array(ComparisonRowSchema),
    })
    .optional(),
  mnemonic: z.string(),
  linkNote: z.string(),
  starred: z.boolean().optional(),
  suspended: z.boolean().optional(),
  suspendedReason: z.string().max(240).optional(),
  suspendedAt: z.string().optional(),
  source: z.enum(['seed', 'mistake', 'notes', 'dictionary', 'external-pack']).optional(),
  verificationStatus: ContentVerificationStatusSchema.optional(),
  externalMeta: ExternalCardMetaSchema.optional(),
  createdAt: z.string(),
  fsrs: SerializedFsrsSchema,
});

export const DailyProgressSchema = z.object({
  dateKey: z.string().min(1),
  cardsReviewed: z.number().int().min(0),
  casesCompleted: z.number().int().min(0),
  mistakesAnalyzed: z.number().int().min(0),
  podcastsListened: z.number().int().min(0),
});

const StudyEntityRecordSchema = z
  .object({
    id: z.string().trim().min(1),
  })
  .passthrough();

const StudyDataPayloadSchema = z.object({
  seededVersion: z.number().int().min(1).max(20).optional(),
  profile: StudyProfileSchema,
  cards: z.array(StudyFlashcardSchema),
  knowledgeEntries: z.array(KnowledgeEntrySchema).optional(),
  mistakes: z.array(StudyEntityRecordSchema),
  cases: z.array(StudyEntityRecordSchema),
  podcasts: z.array(StudyEntityRecordSchema),
  daily: DailyProgressSchema,
  activeSession: ActiveReviewSessionSchema.nullable().optional(),
  externalKnowledge: ExternalKnowledgeStoreSchema.optional(),
});

type StudyDataPayload = z.infer<typeof StudyDataPayloadSchema>;

function validateStudyReferentialIntegrity(
  data: StudyDataPayload,
  ctx: z.RefinementCtx,
  prefix: Array<string | number>
) {
  const cardIds = new Set<string>();
  for (let i = 0; i < data.cards.length; i++) {
    const id = data.cards[i].id;
    if (cardIds.has(id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...prefix, 'cards', i, 'id'],
        message: `存在重复的记忆卡 ID：${id}`,
      });
    }
    cardIds.add(id);
  }

  const entries = data.knowledgeEntries;
  if (entries !== undefined) {
    const entryIds = new Set<string>();
    for (let i = 0; i < entries.length; i++) {
      const id = entries[i].id;
      if (entryIds.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...prefix, 'knowledgeEntries', i, 'id'],
          message: `存在重复的知识词条 ID：${id}`,
        });
      }
      entryIds.add(id);
    }

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      for (const relId of entry.relatedEntryIds) {
        if (!entryIds.has(relId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [...prefix, 'knowledgeEntries', i, 'relatedEntryIds'],
            message: `词条 ${entry.id} 引用了不存在的关联词条 ID：${relId}`,
          });
        }
      }
    }

    // Validate card -> knowledgeEntryId references
    for (let i = 0; i < data.cards.length; i++) {
      const refId = data.cards[i].knowledgeEntryId;
      if (refId && !entryIds.has(refId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...prefix, 'cards', i, 'knowledgeEntryId'],
          message: `记忆卡 ${data.cards[i].id} 引用了不存在的词条 ID：${refId}`,
        });
      }
    }

    // Validate profile.lastStudiedEntryId
    if (data.profile.lastStudiedEntryId && !entryIds.has(data.profile.lastStudiedEntryId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [...prefix, 'profile', 'lastStudiedEntryId'],
        message: `最近学习的词条 ID 不存在：${data.profile.lastStudiedEntryId}`,
      });
    }
  }

  // Validate activeSession integrity
  const session = data.activeSession;
  if (session) {
    const sessionCardIds = new Set<string>();
    for (let i = 0; i < session.cardIds.length; i++) {
      const id = session.cardIds[i];
      if (sessionCardIds.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...prefix, 'activeSession', 'cardIds', i],
          message: `定时复习队列中存在重复记忆卡 ID：${id}`,
        });
      }
      if (!cardIds.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...prefix, 'activeSession', 'cardIds', i],
          message: `定时复习队列引用了不存在的记忆卡 ID：${id}`,
        });
      }
      sessionCardIds.add(id);
    }

    const completedSet = new Set<string>();
    for (let i = 0; i < session.completedIds.length; i++) {
      const id = session.completedIds[i];
      if (completedSet.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...prefix, 'activeSession', 'completedIds', i],
          message: `已完成复习列表中存在重复记忆卡 ID：${id}`,
        });
      }
      if (!sessionCardIds.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [...prefix, 'activeSession', 'completedIds', i],
          message: `已完成复习列表引用了不在当前队列中的记忆卡 ID：${id}`,
        });
      }
      completedSet.add(id);
    }

    if (session.requeuedIds) {
      const requeuedSet = new Set<string>();
      for (let i = 0; i < session.requeuedIds.length; i++) {
        const id = session.requeuedIds[i];
        if (requeuedSet.has(id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [...prefix, 'activeSession', 'requeuedIds', i],
            message: `重排复习列表中存在重复记忆卡 ID：${id}`,
          });
        }
        if (!sessionCardIds.has(id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [...prefix, 'activeSession', 'requeuedIds', i],
            message: `重排复习列表引用了不在当前队列中的记忆卡 ID：${id}`,
          });
        }
        requeuedSet.add(id);
      }
    }
  }
}

export const PersistedStateSchema = StudyDataPayloadSchema.extend({
  seededVersion: z.number().int().min(1).max(20),
  knowledgeEntries: z.array(KnowledgeEntrySchema),
}).superRefine((data, ctx) => {
  validateStudyReferentialIntegrity(data, ctx, []);
});

export const StudyBackupSchema = z
  .object({
    schemaVersion: z.number().int().min(1).max(5),
    exportedAt: z.string(),
    data: StudyDataPayloadSchema,
  })
  .superRefine((backup, ctx) => {
    validateStudyReferentialIntegrity(backup.data, ctx, ['data']);
  });
