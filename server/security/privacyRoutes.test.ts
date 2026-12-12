import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildMinimalTestPdfBase64,
  buildMinimalTestPngBase64,
} from './localDocumentScanner.test';
import { LocalScanError } from './localDocumentScanner';

test('all 7 /api/ai/* endpoints enforce pre-outbound local PDF/image/text PHI interception, privacyConfirmed, and full output field checks', async (t) => {
  // The quota guard reads its path at module initialization. Never share counters with the app.
  const dir = mkdtempSync(join(tmpdir(), 'nurnote-privacy-'));
  const prevQuota = process.env.QUOTA_STORE_PATH;
  process.env.QUOTA_STORE_PATH = join(dir, 'quota.json');
  t.after(() => {
    if (prevQuota === undefined) delete process.env.QUOTA_STORE_PATH;
    else process.env.QUOTA_STORE_PATH = prevQuota;
    rmSync(dir, { recursive: true, force: true });
  });
  const { createApp } = await import('../../server');
  const prevInviteCodes = process.env.APP_INVITE_CODES;
  process.env.APP_INVITE_CODES = '';

  const spyState: {
    externalAiCallCount: number;
    lastLlmParams: { userContent?: string; imageBase64?: string } | null;
  } = {
    externalAiCallCount: 0,
    lastLlmParams: null,
  };
  let mockLlmReply = JSON.stringify({
    cards: [
      {
        subject: '专业知识',
        chapter: '消化系统 · 急腹症',
        front: '急性胰腺炎血淀粉酶何时开始升高？',
        back: '发病后 6～12 小时升高，48 小时开始下降。',
        mnemonic: '血六尿十二',
        linkNote: '重症关注血钙与休克监测',
      },
    ],
  });

  const phiImageBase64 = buildMinimalTestPngBase64();
  const cleanImageBase64 = buildMinimalTestPngBase64('Note', 'clean-exam-image');

  const app = createApp({
    getProviders: () => ({
      textProvider: 'deepseek',
      visionProvider: 'deepseek',
      ttsProvider: 'browser-only',
      deepseekModel: 'deepseek-chat',
      deepseekBaseUrl: 'https://api.deepseek.com',
    }),
    // Note: intentionally DO NOT mock extractPdfText so /api/ai/generate-cards runs the REAL local unpdf parser!
    scanImageLocally: async (imageBase64) => {
      if (imageBase64 === phiImageBase64) {
        throw new LocalScanError(
          'PHI_DETECTED',
          '图片本地预检中检测到疑似真实患者姓名，已在发送给外部 AI 前拦截。',
          400
        );
      }
      return {
        ocrText: '急性左心衰端坐位双腿下垂',
        metadataText: '',
        ocrStatus: 'passed',
        confidence: 92,
      };
    },
    callTextLlm: async (params) => {
      spyState.externalAiCallCount += 1;
      spyState.lastLlmParams = {
        userContent: params.userContent,
        imageBase64: params.imageBase64,
      };
      return mockLlmReply;
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    if (prevInviteCodes === undefined) {
      delete process.env.APP_INVITE_CODES;
    } else {
      process.env.APP_INVITE_CODES = prevInviteCodes;
    }
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  let ipSeq = 1;
  async function postJson(endpoint: string, payload: unknown) {
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': `10.99.1.${ipSeq++}`,
      },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as Record<string, unknown>;
    return { status: res.status, body };
  }

  // 1. All 7 endpoints block text/history/dialogue PHI with ZERO external AI calls
  const textPhiCases: Array<{ name: string; endpoint: string; payload: unknown }> = [
    {
      name: 'analyze-mistake blocks patient name + phone',
      endpoint: '/api/ai/analyze-mistake',
      payload: { text: '患者：张伟 联系电话 138-1234-5678 急性左心衰处理' },
    },
    {
      name: 'generate-cards blocks PHI in notes',
      endpoint: '/api/ai/generate-cards',
      payload: { notes: '病人：李四 住院号：2026041208 急性胰腺炎护理' },
    },
    {
      name: 'case-tutor blocks PHI in userMessage',
      endpoint: '/api/ai/case-tutor',
      payload: {
        caseVignette: '患者，男，60岁，急性心衰入院。',
        questionStem: '首要护理措施是？',
        options: ['A. 坐位双腿下垂', 'B. 平卧位'],
        correctOption: 'A. 坐位双腿下垂',
        selectedOption: 'B. 平卧位',
        userMessage: '床号：12床，为什么不能平卧？',
        history: [],
      },
    },
    {
      name: 'case-tutor blocks PHI inside conversation history',
      endpoint: '/api/ai/case-tutor',
      payload: {
        caseVignette: '患者，男，60岁，急性心衰入院。',
        questionStem: '首要护理措施是？',
        options: ['A. 坐位双腿下垂', 'B. 平卧位'],
        correctOption: 'A. 坐位双腿下垂',
        selectedOption: 'B. 平卧位',
        userMessage: '请再讲讲原理',
        history: [{ role: 'user', content: '患者身份证 310101199001011234 请帮忙看看' }],
      },
    },
    {
      name: 'generate-case blocks PHI in topic',
      endpoint: '/api/ai/generate-case',
      payload: { topic: '患者：张伟 急性心肌梗死护理' },
    },
    {
      name: 'generate-podcast-script blocks PHI in notes',
      endpoint: '/api/ai/generate-podcast-script',
      payload: {
        topic: '循环系统复盘',
        notes: '家属联系 138 1234 5678 洋地黄中毒处理',
      },
    },
    {
      name: 'draft-knowledge blocks PHI in topicOrNote',
      endpoint: '/api/ai/draft-knowledge',
      payload: { topicOrNote: '床号：08床 急性左心衰氧疗要点' },
    },
    {
      name: 'synthesize-podcast blocks PHI in dialogue lines',
      endpoint: '/api/ai/synthesize-podcast',
      payload: {
        lines: [
          { speaker: '林姐', text: '今天复盘一个真实病例，就诊人：王五，住院号：2026041208。' },
        ],
      },
    },
  ];

  for (const tc of textPhiCases) {
    const { status, body } = await postJson(tc.endpoint, tc.payload);
    assert.equal(status, 400, `${tc.name}: expected 400, got ${status} (${JSON.stringify(body)})`);
    assert.equal(body.code, 'PHI_DETECTED', `${tc.name}: expected PHI_DETECTED`);
  }
  assert.equal(spyState.externalAiCallCount, 0, 'Text PHI blocks must make zero external AI calls');

  // 2. Server-side privacyConfirmed enforcement on image & PDF uploads
  const missingConfirmMistake = await postJson('/api/ai/analyze-mistake', {
    imageBase64: cleanImageBase64,
    imageMimeType: 'image/png',
  });
  assert.equal(missingConfirmMistake.status, 400);
  assert.equal(missingConfirmMistake.body.code, 'PRIVACY_CONFIRMATION_REQUIRED');

  const missingConfirmCards = await postJson('/api/ai/generate-cards', {
    fileBase64: buildMinimalTestPdfBase64('Acute pancreatitis notes'),
    fileMimeType: 'application/pdf',
    fileName: 'handout.pdf',
  });
  assert.equal(missingConfirmCards.status, 400);
  assert.equal(missingConfirmCards.body.code, 'PRIVACY_CONFIRMATION_REQUIRED');
  assert.equal(spyState.externalAiCallCount, 0);

  // 3. REAL local PDF extraction intercepts PHI PDF BEFORE any external AI call
  const realPhiPdf = buildMinimalTestPdfBase64('Hospital record phone 138-1234-5678 pancreatitis');
  const phiPdfRes = await postJson('/api/ai/generate-cards', {
    fileBase64: realPhiPdf,
    fileMimeType: 'application/pdf',
    fileName: 'case-notes.pdf',
    privacyConfirmed: true,
  });
  assert.equal(phiPdfRes.status, 400);
  assert.equal(phiPdfRes.body.code, 'PHI_DETECTED');
  assert.equal(spyState.externalAiCallCount, 0, 'PHI PDF must be intercepted locally before calling external AI');

  // 4. REAL image-only scanned PDF (no text layer) fails closed BEFORE any external AI call
  const realEmptyPdf = buildMinimalTestPdfBase64('');
  const emptyPdfRes = await postJson('/api/ai/generate-cards', {
    fileBase64: realEmptyPdf,
    fileMimeType: 'application/pdf',
    fileName: 'scanned.pdf',
    privacyConfirmed: true,
  });
  assert.equal(emptyPdfRes.status, 400);
  assert.equal(emptyPdfRes.body.code, 'PDF_NO_TEXT_LAYER');
  assert.equal(spyState.externalAiCallCount, 0, 'Unscannable PDF must never reach external AI');

  // 5. Image local OCR pre-check blocks PHI on BOTH analyze-mistake and generate-cards BEFORE external AI
  const phiImgMistake = await postJson('/api/ai/analyze-mistake', {
    imageBase64: phiImageBase64,
    imageMimeType: 'image/png',
    privacyConfirmed: true,
  });
  assert.equal(phiImgMistake.status, 400);
  assert.equal(phiImgMistake.body.code, 'PHI_DETECTED');

  const phiImgCards = await postJson('/api/ai/generate-cards', {
    fileBase64: phiImageBase64,
    fileMimeType: 'image/png',
    fileName: 'photo.png',
    privacyConfirmed: true,
  });
  assert.equal(phiImgCards.status, 400);
  assert.equal(phiImgCards.body.code, 'PHI_DETECTED');
  assert.equal(spyState.externalAiCallCount, 0, 'PHI image must be intercepted locally before calling external AI');

  // 6. Clean REAL PDF passes local scan and forwards ONLY clean extracted text (never raw PDF bytes)
  const realCleanPdf = buildMinimalTestPdfBase64('Acute pancreatitis serum amylase rises 6 to 12 hours');
  const cleanPdfRes = await postJson('/api/ai/generate-cards', {
    fileBase64: realCleanPdf,
    fileMimeType: 'application/pdf',
    fileName: 'pancreatitis.pdf',
    privacyConfirmed: true,
  });
  assert.equal(cleanPdfRes.status, 200);
  assert.equal(spyState.externalAiCallCount, 1);
  assert.equal(spyState.lastLlmParams?.imageBase64, undefined, 'Raw PDF bytes must never be passed as inline binary');
  assert.match(spyState.lastLlmParams?.userContent ?? '', /Acute pancreatitis/);

  // 7. Full output field check catches PHI hidden in trapAnalysis / fourSubjectLink.practice / chapter
  mockLlmReply = JSON.stringify({
    title: '急性左心衰急救',
    subject: '专业知识',
    chapter: '循环系统 · 心力衰竭',
    questionExtract: '患者突发夜间端坐呼吸伴粉红色泡沫痰',
    correctAnswer: '立即端坐双腿下垂并吸氧',
    trapAnalysis: '注意区分体位与氧疗',
    fourSubjectLink: {
      basic: '肺毛细血管静水压骤升',
      related: '利尿扩血管',
      professional: '端坐双腿下垂',
      practice: '病房记录联系家属 138-1234-5678 随访',
    },
    mnemonic: '端坐垂腿减回血',
    flashcardFront: '急性左心衰首选体位？',
    flashcardBack: '端坐位，双腿下垂',
  });

  const leakedPracticeRes = await postJson('/api/ai/analyze-mistake', {
    text: '患者，女，65岁，突发粉红色泡沫痰，首选体位是？',
  });
  assert.equal(leakedPracticeRes.status, 400);
  assert.equal(leakedPracticeRes.body.code, 'PHI_DETECTED');

  mockLlmReply = JSON.stringify({
    cards: [
      {
        subject: '专业知识',
        chapter: '病房床号：12床 消化系统',
        front: '急性胰腺炎血淀粉酶何时升高？',
        back: '6～12 小时升高',
        mnemonic: '血六尿十二',
        linkNote: '监测血钙',
      },
    ],
  });
  const leakedChapterRes = await postJson('/api/ai/generate-cards', {
    notes: '急性胰腺炎血淀粉酶 6～12h 升高',
  });
  assert.equal(leakedChapterRes.status, 400);
  assert.equal(leakedChapterRes.body.code, 'PHI_DETECTED');
});
