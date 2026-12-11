import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AnalyzeMistakeRequestSchema,
  AnalyzeMistakeResponseSchema,
  detectPatientPrivacyRisk,
  DraftKnowledgeEntryResponseSchema,
  GenerateCardsRequestSchema,
  GenerateCaseResponseSchema,
  StudyBackupSchema,
} from './aiSchemas';

test('AnalyzeMistakeRequestSchema and GenerateCardsRequestSchema reject empty inputs and unconfirmed binary uploads', () => {
  const res = AnalyzeMistakeRequestSchema.safeParse({ text: '   ' });
  assert.equal(res.success, false);

  const unconfirmedImg = AnalyzeMistakeRequestSchema.safeParse({
    imageBase64: 'iVBORw0KGgo=',
    imageMimeType: 'image/png',
  });
  assert.equal(unconfirmedImg.success, false);

  const confirmedImg = AnalyzeMistakeRequestSchema.safeParse({
    imageBase64: 'iVBORw0KGgo=',
    imageMimeType: 'image/png',
    privacyConfirmed: true,
  });
  assert.equal(confirmedImg.success, true);

  const unconfirmedPdf = GenerateCardsRequestSchema.safeParse({
    fileBase64: 'JVBERi0xLjQ=',
    fileMimeType: 'application/pdf',
    fileName: 'notes.pdf',
  });
  assert.equal(unconfirmedPdf.success, false);

  const confirmedPdf = GenerateCardsRequestSchema.safeParse({
    fileBase64: 'JVBERi0xLjQ=',
    fileMimeType: 'application/pdf',
    fileName: 'notes.pdf',
    privacyConfirmed: true,
  });
  assert.equal(confirmedPdf.success, true);
});

test('AnalyzeMistakeResponseSchema coerces unknown subject safely and rejects missing fields', () => {
  const valid = AnalyzeMistakeResponseSchema.safeParse({
    title: '洋地黄中毒判断',
    subject: '未知科目',
    chapter: '循环系统',
    questionExtract: '患者长期服用地高辛出现室早二联律',
    correctAnswer: '低钾血症是最常见诱因',
    trapAnalysis: '注意区分快慢心律失常处理药物',
    fourSubjectLink: {
      basic: '低钾增强心肌对洋地黄亲和力',
      related: '监测血钾与心电图',
      professional: '心率小于60停药',
      practice: '发药前数脉搏1分钟',
    },
    mnemonic: '快补钾慢阿托',
    flashcardFront: '洋地黄中毒最常见诱因？',
    flashcardBack: '低钾血症',
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.subject, '专业知识');
  }

  const invalid = AnalyzeMistakeResponseSchema.safeParse({ title: '缺字段' });
  assert.equal(invalid.success, false);
});

test('GenerateCaseResponseSchema rejects out-of-bounds correctIndex', () => {
  const badCase = GenerateCaseResponseSchema.safeParse({
    title: '硫酸镁中毒',
    department: '产科',
    subject: '专业实践能力',
    vignette: '孕妇静脉滴注硫酸镁后出现呼吸减慢、膝腱反射消失、尿量减少。',
    vitals: [{ label: '呼吸', value: '12次/分', abnormal: true }],
    keyClues: ['膝腱反射消失'],
    questions: [
      {
        stem: '首选解毒药物是？',
        options: ['A. 10%葡萄糖酸钙', 'B. 地西泮'],
        correctIndex: 5,
        socraticHint: '看钙镁拮抗',
        explanation: '钙离子可拮抗镁离子毒性',
        mnemonic: '镁毒钙解',
      },
    ],
  });
  assert.equal(badCase.success, false);
});

test('StudyBackupSchema rejects malformed backup payloads, broken knowledgeEntries, duplicate IDs, and dangling relatedEntryIds', () => {
  const bad = StudyBackupSchema.safeParse({ schemaVersion: 1, data: {} });
  assert.equal(bad.success, false);

  const baseProfile = {
    examTrack: 'junior' as const,
    examDate: '2027-04-18',
    shiftMode: 'day' as const,
    streakDays: 3,
    lastActiveDate: '2026-12-05',
    darkMode: false,
  };
  const baseDaily = {
    dateKey: '2026-12-05',
    cardsReviewed: 2,
    casesCompleted: 0,
    mistakesAnalyzed: 0,
    podcastsListened: 0,
  };

  // Malformed knowledgeEntries (missing required fields like aliases / keyPoints)
  const brokenEntry = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: baseProfile,
      knowledgeEntries: [{ id: 'ke-1', title: '不完整词条' }],
      cards: [],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
    },
  });
  assert.equal(brokenEntry.success, false);

  const validEntry = {
    id: 'ke-1',
    title: '洋地黄中毒',
    aliases: ['地高辛'],
    subject: '专业知识',
    chapter: '循环系统',
    summary: '安全窗窄，低钾最易诱发',
    keyPoints: ['脉率<60次/分停药'],
    mnemonic: '快补钾慢阿托',
    comparisons: [],
    relatedEntryIds: [],
    sourceRefs: ['内科护理学'],
    verificationStatus: 'builtin',
    createdAt: '2026-12-05T08:00:00.000Z',
  };

  // Duplicate entry IDs rejected
  const dupIds = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: baseProfile,
      knowledgeEntries: [validEntry, { ...validEntry }],
      cards: [],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
    },
  });
  assert.equal(dupIds.success, false);

  // Dangling relatedEntryIds rejected
  const danglingRef = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: baseProfile,
      knowledgeEntries: [{ ...validEntry, relatedEntryIds: ['ke-does-not-exist'] }],
      cards: [],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
    },
  });
  assert.equal(danglingRef.success, false);

  const validCard = {
    id: 'card-1',
    subject: '专业知识',
    chapter: '循环系统',
    front: '洋地黄中毒最常见诱因？',
    back: '低钾血症',
    mnemonic: '快补钾慢阿托',
    linkNote: '发药前数脉搏1分钟',
    cardKind: 'concept',
    knowledgeEntryId: 'ke-1',
    source: 'seed',
    verificationStatus: 'builtin',
    fsrs: {
      due: '2026-12-05T08:00:00.000Z',
      stability: 0,
      difficulty: 0,
      scheduled_days: 0,
      learning_steps: 0,
      reps: 0,
      lapses: 0,
      state: 0,
    },
    createdAt: '2026-12-05T08:00:00.000Z',
  };

  // Dangling cards[].knowledgeEntryId rejected
  const danglingCardEntry = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: baseProfile,
      knowledgeEntries: [validEntry],
      cards: [{ ...validCard, knowledgeEntryId: 'ke-missing' }],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
    },
  });
  assert.equal(danglingCardEntry.success, false);

  // Dangling profile.lastStudiedEntryId rejected
  const danglingLastEntry = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: { ...baseProfile, lastStudiedEntryId: 'ke-missing' },
      knowledgeEntries: [validEntry],
      cards: [validCard],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
    },
  });
  assert.equal(danglingLastEntry.success, false);

  // Duplicate or dangling activeSession.cardIds rejected
  const dupSessionCardIds = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: baseProfile,
      knowledgeEntries: [validEntry],
      cards: [validCard],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
      activeSession: {
        durationMin: 1,
        cardIds: ['card-1', 'card-1'],
        completedIds: [],
        requeuedIds: [],
        startedAt: '2026-12-05T08:00:00.000Z',
      },
    },
  });
  assert.equal(dupSessionCardIds.success, false);

  const danglingSessionCard = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: baseProfile,
      knowledgeEntries: [validEntry],
      cards: [validCard],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
      activeSession: {
        durationMin: 1,
        cardIds: ['card-does-not-exist'],
        completedIds: [],
        requeuedIds: [],
        startedAt: '2026-12-05T08:00:00.000Z',
      },
    },
  });
  assert.equal(danglingSessionCard.success, false);

  // activeSession.completedIds / requeuedIds outside cardIds or duplicated rejected
  const orphanCompleted = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: baseProfile,
      knowledgeEntries: [validEntry],
      cards: [validCard],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
      activeSession: {
        durationMin: 1,
        cardIds: ['card-1'],
        completedIds: ['card-other'],
        requeuedIds: [],
        startedAt: '2026-12-05T08:00:00.000Z',
      },
    },
  });
  assert.equal(orphanCompleted.success, false);

  const dupRequeued = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: baseProfile,
      knowledgeEntries: [validEntry],
      cards: [validCard],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
      activeSession: {
        durationMin: 1,
        cardIds: ['card-1'],
        completedIds: [],
        requeuedIds: ['card-1', 'card-1'],
        startedAt: '2026-12-05T08:00:00.000Z',
      },
    },
  });
  assert.equal(dupRequeued.success, false);

  // Non-HTTPS medicalSources.url rejected
  const badSourceUrl = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: baseProfile,
      knowledgeEntries: [
        {
          ...validEntry,
          medicalSources: [
            {
              title: 'ESC Guidelines',
              organization: 'ESC',
              version: '2026',
              url: 'javascript:alert(1)',
            },
          ],
        },
      ],
      cards: [validCard],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
    },
  });
  assert.equal(badSourceUrl.success, false);

  // Clean backup with valid references, activeSession, and https medicalSources passes
  const good = StudyBackupSchema.safeParse({
    schemaVersion: 3,
    exportedAt: '2026-12-05T08:00:00.000Z',
    data: {
      profile: { ...baseProfile, lastStudiedEntryId: 'ke-1' },
      knowledgeEntries: [
        {
          ...validEntry,
          medicalSources: [
            {
              title: 'ESC Acute Heart Failure Consensus',
              organization: 'European Society of Cardiology',
              version: '2026',
              url: 'https://www.escardio.org/Guidelines',
            },
          ],
        },
      ],
      cards: [validCard],
      mistakes: [],
      cases: [],
      podcasts: [],
      daily: baseDaily,
      activeSession: {
        durationMin: 3,
        cardIds: ['card-1'],
        completedIds: [],
        requeuedIds: ['card-1'],
        startedAt: '2026-12-05T08:00:00.000Z',
      },
    },
  });
  assert.equal(good.success, true);
});

test('detectPatientPrivacyRisk blocks real patient identifiers while allowing normal clinical exam stems', () => {
  assert.equal(detectPatientPrivacyRisk('患者身份证 310101199001011234 诊断高血压').hasRisk, true);
  assert.equal(detectPatientPrivacyRisk('联系电话 13812345678 随访').hasRisk, true);
  assert.equal(detectPatientPrivacyRisk('家属电话 138-1234-5678 请通知').hasRisk, true);
  assert.equal(detectPatientPrivacyRisk('联系手机 138 1234 5678').hasRisk, true);
  assert.equal(detectPatientPrivacyRisk('住院号：2026041208 急性胰腺炎').hasRisk, true);
  assert.equal(detectPatientPrivacyRisk('床号：12床 今日复查血钾').hasRisk, true);
  assert.equal(detectPatientPrivacyRisk('患者姓名：张伟 65岁').hasRisk, true);
  assert.equal(detectPatientPrivacyRisk('患者：张伟，突发胸痛').hasRisk, true);
  assert.equal(detectPatientPrivacyRisk('病人：李四，拟行手术').hasRisk, true);
  assert.equal(detectPatientPrivacyRisk('就诊人：王五').hasRisk, true);

  // Normal clinical exam stems and drug concentrations must pass cleanly
  assert.equal(
    detectPatientPrivacyRisk(
      'BP 140/90 mmHg，青霉素皮试液 200-500 U/ml，血糖 13.9 mmol/L，尿量 < 400 ml/24h'
    ).hasRisk,
    false
  );
  assert.equal(
    detectPatientPrivacyRisk('患者：女性，65岁，突发胸痛2小时，伴大汗、濒死感。').hasRisk,
    false
  );
  assert.equal(
    detectPatientPrivacyRisk('患者：主诉发热咳嗽3天，咳粉红色泡沫痰。').hasRisk,
    false
  );
  assert.equal(
    detectPatientPrivacyRisk('病人：男性，45岁，饱餐后突发上腹剧痛。').hasRisk,
    false
  );
});

test('DraftKnowledgeEntryResponseSchema accepts structured comparisons, clinicalUpdate, and suggestedCloze', () => {
  const parsed = DraftKnowledgeEntryResponseSchema.safeParse({
    title: '急性胰腺炎',
    aliases: ['胰腺炎'],
    subject: '专业知识',
    chapter: '消化系统',
    summary: '禁食胃肠减压减少胰液分泌',
    keyPoints: ['禁食禁饮', '禁用吗啡'],
    clinicalUpdate: '现代临床早期强调充分补液与营养支持。',
    mnemonic: '禁食减压止痛防休克',
    comparisons: [
      {
        titleA: '水肿型',
        titleB: '出血坏死型',
        rows: [{ aspect: '休克与低钙', a: '少见', b: '常见，预后差' }],
      },
    ],
    suggestedCloze: '急性胰腺炎止痛禁用 {{吗啡}}，避免诱发 Oddi 括约肌痉挛。',
  });
  assert.equal(parsed.success, true);
});


