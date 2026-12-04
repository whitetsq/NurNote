import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AnalyzeMistakeRequestSchema,
  AnalyzeMistakeResponseSchema,
  GenerateCaseResponseSchema,
  StudyBackupSchema,
} from './aiSchemas';

test('AnalyzeMistakeRequestSchema rejects empty text and missing image', () => {
  const res = AnalyzeMistakeRequestSchema.safeParse({ text: '   ' });
  assert.equal(res.success, false);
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

test('StudyBackupSchema rejects malformed backup payloads', () => {
  const bad = StudyBackupSchema.safeParse({ schemaVersion: 1, data: {} });
  assert.equal(bad.success, false);
});
